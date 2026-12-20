import type { NextRequest } from "next/server";

import { BatchConflictError, commitBatch, type BatchOp } from "@/lib/github/batch";
import { withGithubTrace } from "@/lib/github/trace";
import { githubErrorResponse } from "@/lib/github/errors";
import { isFolderMarker, isMarkdown, isProtectedPath, safeRepoPath } from "@/lib/workspace/path";
import { isCanvasPath, isValidCanvasText, MAX_CANVAS_BYTES } from "@/lib/canvas/json-canvas";
import { MAX_META_BYTES, parseMeta } from "@/lib/workspace/meta";
import { withWorkspaceRoute } from "@/lib/security/route";

type Op =
  | { kind?: "put"; path?: string; content?: string; ifAbsent?: boolean }
  | { kind?: "delete"; path?: string }
  | { kind?: "move"; oldPath?: string; newPath?: string }
  | { kind?: "move-dir"; oldPath?: string; newPath?: string }
  | { kind?: "delete-dir"; path?: string };

type Body = {
  owner?: string;
  repo?: string;
  branch?: string;
  message?: string;
  operations?: Op[];
  /**
   * Confirmed overwrite: skip the conflict check that answers 409 when a
   * move / move-dir target or an `ifAbsent` put path already exists.
   */
  overwrite?: boolean;
};

// Hard caps on batch size (VAULT-007): one request may not rewrite hundreds
// of files or megabytes of content in a single commit.
const MAX_OPERATIONS = 50;
const MAX_TOTAL_CONTENT_BYTES = 1024 * 1024;

// Per-user write budget shared with /api/github/file via the same key prefix.
const WRITE_LIMIT = 30;
const WRITE_WINDOW_MS = 60_000;

// Same origin, session, token, write budget, strict repo access and a writable
// branch are the wrapper's (lib/security/route.ts, #470).
const handlePost = withWorkspaceRoute<Body>(
  {
    access: "write",
    target: "body",
    rateLimit: {
      prefix: "write",
      limit: WRITE_LIMIT,
      windowMs: WRITE_WINDOW_MS,
    },
  },
  async ({ token, body, owner, repo, branch, audit }) => {
    const { message, operations } = body;
    if (!branch || !Array.isArray(operations)) {
      return Response.json(
        { error: "owner, repo, branch and operations are required" },
        { status: 400 },
      );
    }

    if (operations.length > MAX_OPERATIONS) {
      return Response.json(
        { error: `Too many operations (max ${MAX_OPERATIONS})` },
        { status: 400 },
      );
    }

    let totalContentBytes = 0;
    const ops: BatchOp[] = [];
    for (const op of operations) {
      if (op.kind === "put") {
        const p = op.path ? safeRepoPath(op.path) : null;
        const marker = p ? isFolderMarker(p) : false;
        const canvas = p ? isCanvasPath(p) : false;
        if (
          !p ||
          (!isMarkdown(p) && !marker && !canvas) ||
          (isProtectedPath(p) && !marker) ||
          typeof op.content !== "string"
        ) {
          return Response.json({ error: "Invalid put operation" }, { status: 400 });
        }
        if (
          marker &&
          (Buffer.byteLength(op.content, "utf-8") > MAX_META_BYTES || !parseMeta(op.content).ok)
        ) {
          // `.meta` may be empty (placeholder) or a valid, small metadata doc.
          return Response.json({ error: "Invalid .meta content" }, { status: 400 });
        }
        if (canvas && (Buffer.byteLength(op.content, "utf-8") > MAX_CANVAS_BYTES || !isValidCanvasText(op.content))) {
          return Response.json({ error: "Invalid canvas content" }, { status: 400 });
        }
        totalContentBytes += Buffer.byteLength(op.content, "utf-8");
        ops.push({
          kind: "put",
          path: p,
          content: op.content,
          ifAbsent: op.ifAbsent === true,
        });
      } else if (op.kind === "delete") {
        const p = op.path ? safeRepoPath(op.path) : null;
        if (
          !p ||
          (!isMarkdown(p) && !isFolderMarker(p) && !isCanvasPath(p)) ||
          (isProtectedPath(p) && !isFolderMarker(p))
        ) {
          return Response.json({ error: "Invalid delete operation" }, { status: 400 });
        }
        ops.push({ kind: "delete", path: p });
      } else if (op.kind === "move") {
        const oldP = op.oldPath ? safeRepoPath(op.oldPath) : null;
        const newP = op.newPath ? safeRepoPath(op.newPath) : null;
        if (
          !oldP ||
          !newP ||
          (!isMarkdown(oldP) && !isFolderMarker(oldP) && !isCanvasPath(oldP)) ||
          (!isMarkdown(newP) && !isFolderMarker(newP) && !isCanvasPath(newP)) ||
          // A canvas stays a canvas, a note a note.
          isCanvasPath(oldP) !== isCanvasPath(newP) ||
          (isProtectedPath(oldP) && !isFolderMarker(oldP)) ||
          (isProtectedPath(newP) && !isFolderMarker(newP))
        ) {
          return Response.json({ error: "Invalid move operation" }, { status: 400 });
        }
        ops.push({ kind: "move", oldPath: oldP, newPath: newP });
      } else if (op.kind === "move-dir") {
        // Folder rename: expanded server-side against the git tree (see
        // commitBatch), so a folder with many files still fits in one op.
        const oldP = op.oldPath ? safeRepoPath(op.oldPath) : null;
        const newP = op.newPath ? safeRepoPath(op.newPath) : null;
        if (
          !oldP ||
          !newP ||
          isProtectedPath(oldP) ||
          isProtectedPath(newP) ||
          newP.startsWith(`${oldP}/`)
        ) {
          return Response.json({ error: "Invalid move-dir operation" }, { status: 400 });
        }
        ops.push({ kind: "move-dir", oldPath: oldP, newPath: newP });
      } else if (op.kind === "delete-dir") {
        const p = op.path ? safeRepoPath(op.path) : null;
        if (!p || isProtectedPath(p)) {
          return Response.json({ error: "Invalid delete-dir operation" }, { status: 400 });
        }
        ops.push({ kind: "delete-dir", path: p });
      } else {
        return Response.json({ error: "Unknown operation kind" }, { status: 400 });
      }
    }

    if (totalContentBytes > MAX_TOTAL_CONTENT_BYTES) {
      return Response.json({ error: "Batch content too large" }, { status: 413 });
    }

    if (ops.length === 0) {
      return Response.json({ ok: true, committed: false });
    }

    const commitMessage =
      typeof message === "string" && message.trim().length > 0
        ? message.trim()
        : `Update ${ops.length} files`;

    try {
      const result = await commitBatch(token, owner, repo, branch, commitMessage, ops, {
        overwrite: body.overwrite === true,
      });

      if (result.committed) {
        const base = { branch, commit_sha: result.commitSha ?? null };
        for (const op of ops) {
          // Directory ops are audited below via their per-file expansions, so
          // every affected path gets exactly one entry.
          if (op.kind === "move-dir" || op.kind === "delete-dir") continue;
          audit({
            ...base,
            path: op.kind === "move" ? `${op.oldPath} -> ${op.newPath}` : op.path,
            op: op.kind,
          });
        }
        for (const move of result.expandedMoves) {
          audit({
            ...base,
            path: `${move.oldPath} -> ${move.newPath}`,
            op: "move",
          });
        }
        for (const path of result.expandedDeletes) {
          audit({ ...base, path, op: "delete" });
        }
      }

      return Response.json({
        ok: true,
        committed: result.committed,
        commitSha: result.commitSha,
        // Protected files a move-dir / delete-dir left in place, so the UI can
        // tell the user the folder operation wasn't all-encompassing.
        skipped: result.skippedPaths,
      });
    } catch (error) {
      if (error instanceof BatchConflictError) {
        // The client offers an explicit overwrite (resend with overwrite: true)
        // instead of this route ever clobbering existing files silently.
        return Response.json({ error: error.message, conflicts: error.paths }, { status: 409 });
      }
      return githubErrorResponse(error);
    }
  },
);

export async function POST(request: NextRequest) {
  return withGithubTrace("api:batch.POST", () => handlePost(request));
}
