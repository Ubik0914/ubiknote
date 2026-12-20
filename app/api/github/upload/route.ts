import { putBinaryFile, getFileSha } from "@/lib/github/file";
import { githubErrorResponse } from "@/lib/github/errors";
import { bytesMatchExtension, mediaExtension, mediaKind } from "@/lib/workspace/media";
import { fontBytesMatch, isWorkspaceFontPath } from "@/lib/workspace/workspace-fonts";
import { isProtectedPath, safeRepoPath } from "@/lib/workspace/path";
import { withWorkspaceRoute } from "@/lib/security/route";

// Shares the interactive write budget with note/settings commits (VAULT-007).
const WRITE_LIMIT = 30;
const WRITE_WINDOW_MS = 60_000;

// Attachments are decoded from Base64, so cap the *decoded* size. 10 MiB keeps
// a single commit small; the hosting platform's request limit is lower still
// (the editor checks that before sending — see MAX_GITHUB_ATTACHMENT_BYTES).
const MAX_UPLOAD_BYTES = 10 * 1024 * 1024;

// Media only — raster images, audio, video, PDF (lib/workspace/media.ts) —
// and the bytes must be the format the name says. Refusing to write SVG keeps
// script-capable markup out of the repo (SVG already committed elsewhere
// still *displays*; it just can't be created through this endpoint).

type PutBody = {
  owner?: string;
  repo?: string;
  branch?: string;
  /** Repo-relative destination path, including the (unique) filename. */
  path?: string;
  /** The file's bytes, Base64-encoded (the Contents API's native format). */
  contentBase64?: string;
};

// Commits an attachment into the workspace repo. Locked to media extensions,
// checked against the bytes, so it can't be repurposed to write arbitrary
// repo files. Same
// origin, session, token, write budget, strict repo access and a writable
// branch are the wrapper's (lib/security/route.ts, #470).
export const POST = withWorkspaceRoute<PutBody>(
  {
    access: "write",
    target: "body",
    rateLimit: { prefix: "write", limit: WRITE_LIMIT, windowMs: WRITE_WINDOW_MS },
  },
  async ({ token, body, owner, repo, branch, audit }) => {
    const { contentBase64 } = body;
    if (!body.path || !branch || typeof contentBase64 !== "string") {
      return Response.json(
        { error: "owner, repo, path, branch and contentBase64 are required" },
        { status: 400 },
      );
    }

    const path = safeRepoPath(body.path);
    // An attachment, or a font file in the workspace's fonts folder (Settings →
    // Text) — fonts are not attachments and are taken nowhere else.
    const font = !!path && isWorkspaceFontPath(path);
    if (!path || (!mediaKind(path) && !font) || isProtectedPath(path)) {
      return Response.json({ error: "Invalid path" }, { status: 400 });
    }

    // Decode once and enforce the decoded-size cap before touching GitHub. A
    // stray data-URL prefix ("data:image/png;base64,") is stripped so callers
    // can pass either form. Buffer.from tolerates whitespace and ignores
    // trailing junk, so an empty result means the input carried no real
    // Base64 payload.
    const normalized = contentBase64.replace(/^data:[^,]*,/, "").trim();
    const buffer = Buffer.from(normalized, "base64");
    if (buffer.length === 0) {
      return Response.json({ error: "Empty or invalid file data" }, { status: 400 });
    }
    if (buffer.length > MAX_UPLOAD_BYTES) {
      return Response.json({ error: "File too large" }, { status: 413 });
    }
    const head = new Uint8Array(buffer.subarray(0, 16));
    if (font ? !fontBytesMatch(head, path) : !bytesMatchExtension(head, mediaExtension(path))) {
      return Response.json({ error: "The file is not what its name says" }, { status: 400 });
    }

    try {
      // Attachments are create-only: the client picks a collision-free name,
      // so a pre-existing blob at this path means a genuine race — refuse
      // rather than overwrite someone's file.
      const existing = await getFileSha(token, owner, repo, path, branch);
      if (existing) {
        return Response.json(
          { error: `"${path}" already exists.`, conflicts: [path] },
          { status: 409 },
        );
      }

      const result = await putBinaryFile(
        token,
        owner,
        repo,
        path,
        buffer.toString("base64"),
        `Add attachment ${path}`,
        branch,
      );

      audit({
        branch,
        path,
        op: "put",
        commit_sha: result.commitSha,
        github_request_id: result.githubRequestId,
      });

      return Response.json({ ok: true, path });
    } catch (error) {
      return githubErrorResponse(error);
    }
  },
);
