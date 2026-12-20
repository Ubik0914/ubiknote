import { BatchConflictError, commitBatch } from "@/lib/github/batch";
import { getFileContent } from "@/lib/github/file";
import { getTree } from "@/lib/github/tree";
import { githubErrorResponse } from "@/lib/github/errors";
import { isImage, isMarkdown, isProtectedPath, safeRepoPath } from "@/lib/workspace/path";
import { rewriteAssetLinks, rewriteWikiLinks } from "@/lib/workspace/rename";
import { withWorkspaceRoute } from "@/lib/security/route";

// Shares the per-user write budget with the other write routes.
const WRITE_LIMIT = 30;
const WRITE_WINDOW_MS = 60_000;

const MAX_CONTENT_BYTES = 1024 * 1024;

// Link scanning fans out into one GitHub read per note (VAULT-007): cap how
// many notes one rename may scan, skip pathological single notes, and give
// up on link updates (but still rename) when the rewrite grows too large.
const MAX_SCAN_FILES = 500;
const MAX_LINK_FILE_BYTES = 256 * 1024;
const MAX_LINK_UPDATES = 100;
const MAX_LINK_UPDATE_BYTES = 2 * 1024 * 1024;
const FETCH_CONCURRENCY = 8;

// The subset of batch ops a note rename produces; keeps audit logging
// narrowly typed compared to the full BatchOp union.
type RenameOp =
  | { kind: "put"; path: string; content: string; ifAbsent?: boolean }
  | { kind: "delete"; path: string }
  | { kind: "move"; oldPath: string; newPath: string };

type Body = {
  owner?: string;
  repo?: string;
  branch?: string;
  oldPath?: string;
  newPath?: string;
  /** New body for the note (editor renames save pending edits in the same
   * commit). Omitted = pure move keeping the existing content. */
  content?: string;
  message?: string;
  overwrite?: boolean;
  /**
   * Commit this client's own last autosave of the note created. When the
   * branch is still there, the rename replaces it instead of stacking a
   * second commit beside it, so renaming a note you were just editing stays
   * one commit rather than two.
   */
  parentCommitSha?: string;
};

async function mapLimit<T>(
  items: T[],
  limit: number,
  fn: (item: T) => Promise<void>,
): Promise<void> {
  for (let i = 0; i < items.length; i += limit) {
    await Promise.all(items.slice(i, i + limit).map(fn));
  }
}

/**
 * Renames a note or an image and, in the same commit, rewrites the references
 * that pointed at it in other notes — `[[wiki links]]` for notes, `![[embeds]]`
 * for images — so a rename doesn't silently break backlinks or embeds.
 *
 * Same origin, session, token, write budget, strict repo access and a writable
 * branch are the wrapper's (lib/security/route.ts, #470).
 */
export const POST = withWorkspaceRoute<Body>(
  {
    access: "write",
    target: "body",
    rateLimit: { prefix: "write", limit: WRITE_LIMIT, windowMs: WRITE_WINDOW_MS },
  },
  async ({ token, body, owner, repo, branch, audit }) => {
    if (!branch || !body.oldPath || !body.newPath) {
      return Response.json(
        { error: "owner, repo, branch, oldPath and newPath are required" },
        { status: 400 },
      );
    }

    const oldPath = safeRepoPath(body.oldPath);
    const newPath = safeRepoPath(body.newPath);
    // A rename keeps the file's kind: note→note (rewrite `[[links]]`) or
    // image→image (rewrite `![[embeds]]`). Mixing kinds is rejected.
    const renamingNote =
      oldPath !== null && newPath !== null && isMarkdown(oldPath) && isMarkdown(newPath);
    const renamingImage =
      oldPath !== null && newPath !== null && isImage(oldPath) && isImage(newPath);
    if (
      !oldPath ||
      !newPath ||
      (!renamingNote && !renamingImage) ||
      isProtectedPath(oldPath) ||
      isProtectedPath(newPath) ||
      oldPath === newPath
    ) {
      return Response.json({ error: "Invalid path" }, { status: 400 });
    }

    if (body.content !== undefined) {
      if (
        typeof body.content !== "string" ||
        Buffer.byteLength(body.content, "utf-8") > MAX_CONTENT_BYTES
      ) {
        return Response.json({ error: "Invalid content" }, { status: 400 });
      }
    }

    const message =
      typeof body.message === "string" && body.message.trim().length > 0
        ? body.message.trim()
        : `Rename ${oldPath} → ${newPath}`;

    try {
      // Find notes whose wiki links resolve to the note being renamed.
      // resolveNoteTarget needs the pre-rename path list so ambiguous basenames
      // resolve exactly like they do when rendering.
      const tree = await getTree(token, owner, repo, branch);
      const mdPaths = tree.tree
        .filter((e) => e.type === "blob" && isMarkdown(e.path))
        .map((e) => e.path);
      // Embeds/links always live in notes, so we only ever scan Markdown.
      const scanPaths = mdPaths.filter((p) => p !== oldPath).slice(0, MAX_SCAN_FILES);
      const scannedNotes = renamingImage ? mdPaths.length : mdPaths.length - 1;
      const scanTruncated = tree.truncated || scannedNotes > MAX_SCAN_FILES;

      // Resolution needs the target in its path list. Notes resolve against the
      // Markdown set; images against every blob (the image itself isn't Markdown).
      const resolvePaths = renamingImage
        ? tree.tree.filter((e) => e.type === "blob").map((e) => e.path)
        : mdPaths;
      const rewrite = renamingImage ? rewriteAssetLinks : rewriteWikiLinks;

      const changed: { path: string; content: string }[] = [];
      await mapLimit(scanPaths, FETCH_CONCURRENCY, async (path) => {
        try {
          const content = await getFileContent(token, owner, repo, path, branch);
          if (Buffer.byteLength(content, "utf-8") > MAX_LINK_FILE_BYTES) return;
          const rewritten = rewrite(content, oldPath, newPath, resolvePaths);
          if (rewritten !== null) changed.push({ path, content: rewritten });
        } catch {
          // A note that fails to load keeps its old links; don't fail the rename.
        }
      });

      // Over budget → rename anyway, just without link rewriting; the client
      // reports it so the user knows links weren't followed.
      const totalBytes = changed.reduce((sum, f) => sum + Buffer.byteLength(f.content, "utf-8"), 0);
      const linksSkipped = changed.length > MAX_LINK_UPDATES || totalBytes > MAX_LINK_UPDATE_BYTES;
      const linkOps: RenameOp[] = linksSkipped
        ? []
        : changed.map((f) => ({ kind: "put", path: f.path, content: f.content }));

      const renameOps: RenameOp[] =
        body.content !== undefined
          ? [
              { kind: "put", path: newPath, content: body.content, ifAbsent: true },
              { kind: "delete", path: oldPath },
            ]
          : [{ kind: "move", oldPath, newPath }];
      const ops: RenameOp[] = [...renameOps, ...linkOps];

      const commitMessage =
        linkOps.length > 0 ? `${message} (update links in ${linkOps.length} notes)` : message;
      const result = await commitBatch(token, owner, repo, branch, commitMessage, ops, {
        overwrite: body.overwrite === true,
        amendCommitSha:
          typeof body.parentCommitSha === "string" && body.parentCommitSha
            ? body.parentCommitSha
            : undefined,
      });

      if (result.committed) {
        for (const op of ops) {
          audit({
            branch,
            path: op.kind === "move" ? `${op.oldPath} -> ${op.newPath}` : op.path,
            op: op.kind,
            commit_sha: result.commitSha ?? null,
          });
        }
      }

      return Response.json({
        ok: true,
        committed: result.committed,
        commitSha: result.commitSha,
        updatedLinks: linksSkipped ? 0 : linkOps.length,
        linksSkipped: linksSkipped || scanTruncated,
      });
    } catch (error) {
      if (error instanceof BatchConflictError) {
        return Response.json({ error: error.message, conflicts: error.paths }, { status: 409 });
      }
      return githubErrorResponse(error);
    }
  },
);
