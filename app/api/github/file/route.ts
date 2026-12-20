import type { NextRequest } from "next/server";

import { amendOrAppendFile } from "@/lib/github/amend";
import { deleteFile, getFileSha, getFileWithSha } from "@/lib/github/file";
import { commitsSincePath, lastCommitForPath } from "@/lib/github/history";
import { isImage, isMarkdown, isMeta, isProtectedPath, safeRepoPath } from "@/lib/workspace/path";
import { MAX_META_BYTES, parseMeta } from "@/lib/workspace/meta";
import { githubErrorResponse } from "@/lib/github/errors";
import { withGithubTrace } from "@/lib/github/trace";
import { withWorkspaceRoute } from "@/lib/security/route";
import { isCommentPath, MAX_COMMENT_FILE_BYTES, parseCommentFile } from "@/lib/comments/comments";
import { isCanvasPath, isValidCanvasText, MAX_CANVAS_BYTES } from "@/lib/canvas/json-canvas";

// Per-user write budget (VAULT-007). 30 commits/minute is far above any
// interactive editing pattern but stops hot loops from burning the user's
// GitHub rate limit or spamming commit history.
const WRITE_LIMIT = 30;
const WRITE_WINDOW_MS = 60_000;

// Maximum note size accepted by PUT (VAULT-007). 1 MiB of Markdown is already
// an enormous note; anything bigger is abuse or a mistake.
const MAX_CONTENT_BYTES = 1024 * 1024;

// Writes share the per-user budget with /api/github/batch via the key prefix.
const WRITE_GUARDS = {
  access: "write",
  target: "body",
  rateLimit: { prefix: "write", limit: WRITE_LIMIT, windowMs: WRITE_WINDOW_MS },
} as const;

// Returns the raw text content of a file (used for Markdown notes).
export async function GET(request: NextRequest) {
  return withGithubTrace("api:file.GET", () => handleGet(request));
}

// Read: any access level (read-write or public read-only) may fetch. The
// guard preamble is the wrapper's (lib/security/route.ts, #470).
const handleGet = withWorkspaceRoute(
  { access: "read", target: "query" },
  async ({ token, searchParams, owner, repo }) => {
    const rawPath = searchParams.get("path");
    const ref = searchParams.get("ref") ?? undefined;

    if (!rawPath) {
      return Response.json({ error: "owner, repo and path are required" }, { status: 400 });
    }

    const path = safeRepoPath(rawPath);
    if (!path) {
      return Response.json({ error: "Invalid path" }, { status: 400 });
    }

    try {
      // `version=1` asks only "which version is this now", which is the whole
      // question the open note's freshness poll has (components/use-note-freshness.ts).
      // The full read below costs two GitHub calls and the note's bytes; this
      // costs one call and returns a SHA, so a note left open on screen is a
      // request an hour rather than two requests and a megabyte an hour. A
      // missing file answers with a null version rather than 404: a poll must
      // not turn a deleted note into an error on screen.
      if (searchParams.get("version") === "1") {
        const sha = await getFileSha(token, owner, repo, path, ref);
        return Response.json({ path, sha });
      }

      // The SHA rides along because a read is also how the client re-orients
      // after a rejected save: knowing the blob it *would* have overwritten lets
      // it retry still guarded, instead of falling back to a blind write.
      // The commit rides along beside the blob SHA because they answer
      // different questions. The blob says "is this still the current bytes";
      // the commit says "is this still the current *version*", which is what a
      // save has to be anchored to — see lib/github/history.ts.
      const [{ content, sha }, commitSha] = await Promise.all([
        getFileWithSha(token, owner, repo, path, ref),
        lastCommitForPath(token, owner, repo, ref ?? "", path).catch(() => null),
      ]);
      return Response.json({ path, content, sha, commitSha });
    } catch (error) {
      return githubErrorResponse(error);
    }
  },
);

type PutBody = {
  owner?: string;
  repo?: string;
  path?: string;
  branch?: string;
  content?: string;
  message?: string;
  /**
   * Blob SHA the client loaded the note at. When set, it is sent to GitHub
   * as-is so a save against a stale SHA fails with 409 instead of silently
   * overwriting a newer remote version. Omitted = create/overwrite.
   */
  expectedSha?: string;
  /**
   * The write is meant to create a new note: answer 409 when the path
   * already exists instead of silently overwriting it.
   */
  ifAbsent?: boolean;
  /**
   * SHA of the commit the client's own immediately-previous save to this note
   * created (autosave only, this session). When set, the write tries to amend
   * that commit instead of stacking a new one, coalescing consecutive silent
   * autosaves into a single commit. Ignored — falling back to a normal
   * commit — whenever the branch has moved since, so this can never discard
   * someone else's work.
   */
  parentCommitSha?: string;
  /**
   * The commit the client's text came from. When set, the write is refused if
   * anything has been committed to this path since — the integrity check the
   * blob SHA alone cannot make, because a client can hold a SHA that is
   * current and text that is not. See lib/github/history.ts.
   */
  baseCommitSha?: string;
};

// Updates a Markdown note. Restricted to .md paths so this endpoint can't
// be repurposed to clobber arbitrary repo files via the web UI.
export async function PUT(request: NextRequest) {
  return withGithubTrace("api:file.PUT", () => handlePut(request));
}

const handlePut = withWorkspaceRoute<PutBody>(
  WRITE_GUARDS,
  async ({ token, body, owner, repo, branch, audit }) => {
    const { content } = body;
    if (!body.path || !branch || typeof content !== "string") {
      return Response.json(
        { error: "owner, repo, path, branch and content are required" },
        { status: 400 },
      );
    }

    const path = safeRepoPath(body.path);
    if (!path) {
      return Response.json({ error: "Invalid path" }, { status: 400 });
    }

    if (isMeta(path)) {
      // `.meta` is the single dotfile we permit content writes to (folder
      // metadata, e.g. task opt-in). Validate the JSON shape and keep it tiny;
      // every other protected/dotfile rule stays in force.
      if (Buffer.byteLength(content, "utf-8") > MAX_META_BYTES) {
        return Response.json({ error: "Content too large" }, { status: 413 });
      }
      if (!parseMeta(content).ok) {
        return Response.json({ error: "Invalid .meta content" }, { status: 400 });
      }
    } else if (isCommentPath(path)) {
      // A note's comments (#866): JSON beside the note in the config folder,
      // the one other non-Markdown file the app writes. Held to its shape and
      // a size, like `.meta`; nothing else under `.workspace-md/` opens up.
      if (Buffer.byteLength(content, "utf-8") > MAX_COMMENT_FILE_BYTES) {
        return Response.json({ error: "Content too large" }, { status: 413 });
      }
      if (!parseCommentFile(content, path).ok) {
        return Response.json({ error: "Invalid comment file" }, { status: 400 });
      }
    } else if (isCanvasPath(path) && !isProtectedPath(path)) {
      // A JSON Canvas (#870): the canvas view saves the whole file. Held to
      // being a canvas and to a size.
      if (Buffer.byteLength(content, "utf-8") > MAX_CANVAS_BYTES) {
        return Response.json({ error: "Content too large" }, { status: 413 });
      }
      if (!isValidCanvasText(content)) {
        return Response.json({ error: "Invalid canvas" }, { status: 400 });
      }
    } else {
      if (!isMarkdown(path) || isProtectedPath(path)) {
        return Response.json({ error: "Invalid path" }, { status: 400 });
      }
      if (Buffer.byteLength(content, "utf-8") > MAX_CONTENT_BYTES) {
        return Response.json({ error: "Content too large" }, { status: 413 });
      }
    }

    const message =
      typeof body.message === "string" && body.message.trim().length > 0
        ? body.message.trim()
        : `Update ${path}`;

    const expectedSha =
      typeof body.expectedSha === "string" && body.expectedSha.trim().length > 0
        ? body.expectedSha.trim()
        : null;

    const parentCommitSha =
      typeof body.parentCommitSha === "string" && body.parentCommitSha.trim().length > 0
        ? body.parentCommitSha.trim()
        : null;

    const baseCommitSha =
      typeof body.baseCommitSha === "string" && body.baseCommitSha.trim().length > 0
        ? body.baseCommitSha.trim()
        : null;

    try {
      // With expectedSha, GitHub itself rejects stale writes (409) — no
      // read-then-write race. Without it, look up the current SHA so the PUT
      // updates (or creates) whatever is there.
      const sha = expectedSha ?? (await getFileSha(token, owner, repo, path, branch));

      // Has anyone committed to this note since the version being edited? The
      // blob guard below catches the common case, but only this catches a client
      // whose SHA is current and whose text is not — a background re-read can
      // hand it a newer SHA while the buffer still holds the older words, and
      // GitHub would accept that write without complaint.
      //
      // A check that cannot answer never blocks a save: an unrecognised base
      // (older than the lookback, amended away, not visible yet through
      // eventually-consistent reads) falls through to the blob guard.
      if (baseCommitSha && body.ifAbsent !== true) {
        const history = await commitsSincePath(
          token,
          owner,
          repo,
          branch,
          path,
          baseCommitSha,
        ).catch(() => ({ known: false, newer: [] }));
        if (history.known && history.newer.length > 0) {
          return Response.json(
            {
              error: "stale-base",
              path,
              base: baseCommitSha,
              commits: history.newer,
            },
            { status: 409 },
          );
        }
      }

      if (body.ifAbsent === true && sha) {
        return Response.json(
          { error: `"${path}" already exists.`, conflicts: [path] },
          { status: 409 },
        );
      }
      const result = await amendOrAppendFile(
        token,
        owner,
        repo,
        branch,
        path,
        content,
        message,
        parentCommitSha,
        sha,
      );

      audit({
        branch,
        path,
        op: "put",
        before_sha: sha,
        commit_sha: result.commitSha,
        github_request_id: result.githubRequestId,
        amended: result.amended,
        amended_from: result.amended ? parentCommitSha : undefined,
      });

      // Return the new blob SHA so the client can keep editing against it
      // instead of re-reading from GitHub, whose contents/tree reads lag a
      // commit by a few seconds (read-after-write is only eventually consistent).
      // commitSha lets the client chain its *next* autosave onto this one via
      // amendOrAppendFile instead of stacking a fresh commit.
      return Response.json({
        ok: true,
        path,
        sha: result.contentSha,
        commitSha: result.commitSha,
      });
    } catch (error) {
      return githubErrorResponse(error);
    }
  },
);

type DeleteBody = {
  owner?: string;
  repo?: string;
  path?: string;
  branch?: string;
};

export const DELETE = withWorkspaceRoute<DeleteBody>(
  WRITE_GUARDS,
  async ({ token, body, owner, repo, branch, audit }) => {
    if (!body.path || !branch) {
      return Response.json({ error: "owner, repo, path and branch are required" }, { status: 400 });
    }

    const path = safeRepoPath(body.path);
    if (!path || (!isMarkdown(path) && !isImage(path)) || isProtectedPath(path)) {
      return Response.json({ error: "Invalid path" }, { status: 400 });
    }

    try {
      const sha = await getFileSha(token, owner, repo, path, branch);
      if (!sha) {
        return Response.json({ error: "File not found" }, { status: 404 });
      }
      const result = await deleteFile(token, owner, repo, path, sha, `Delete ${path}`, branch);

      audit({
        branch,
        path,
        op: "delete",
        before_sha: sha,
        commit_sha: result.commitSha,
        github_request_id: result.githubRequestId,
      });

      // The commit SHA lets the client offer Undo via /api/github/revert.
      return Response.json({ ok: true, path, commitSha: result.commitSha });
    } catch (error) {
      return githubErrorResponse(error);
    }
  },
);
