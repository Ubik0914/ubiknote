import { GithubError } from "@/lib/github/client";
import { getRawAsset } from "@/lib/github/file";
import { withWorkspaceRoute } from "@/lib/security/route";
import { mediaKind, mediaMime } from "@/lib/workspace/media";
import { fontMime } from "@/lib/workspace/workspace-fonts";
import { safeRepoPath } from "@/lib/workspace/path";

// Streams a repo asset (e.g. an embedded image) through the server so the
// GitHub token is never exposed to the browser.
//
// `errors: "text"` because this route answers with a binary body, so its
// callers read `res.text()` rather than parsing JSON — the one route whose
// guard failures are not `{ error }` (#470).
export const GET = withWorkspaceRoute(
  { access: "read", target: "query", errors: "text" },
  async ({ token, owner, repo, branch, searchParams }) => {
    const rawPath = searchParams.get("path");
    if (!rawPath) {
      return new Response("owner, repo and path are required", { status: 400 });
    }
    const path = safeRepoPath(rawPath);
    if (!path) {
      return new Response("Invalid path", { status: 400 });
    }

    try {
      const { body, contentType } = await getRawAsset(
        token,
        owner,
        repo,
        path,
        branch || undefined,
      );
      // Served by what the name says it is, so audio and video play and a PDF
      // opens in the browser's viewer (GitHub's raw answer is often a bare
      // octet-stream). A PDF is the one type shown framed in a note, so it
      // alone may be framed by this origin and skips the sandbox — a
      // sandboxed document gets no PDF viewer.
      const pdf = mediaKind(path) === "pdf";
      return new Response(body, {
        headers: {
          "Content-Type": mediaMime(path) ?? fontMime(path) ?? contentType,
          // Private content: allow the browser to cache for this user only.
          "Cache-Control": "private, max-age=3600",
          // Defense in depth for SVG assets: if one is opened directly as a
          // top-level document, the sandbox CSP blocks any embedded scripts from
          // running (rendering as an <img> was never a risk). nosniff stops the
          // browser from re-interpreting the declared type.
          "Content-Security-Policy": pdf
            ? "default-src 'none'; frame-ancestors 'self'"
            : "default-src 'none'; sandbox; style-src 'unsafe-inline'; frame-ancestors 'none'",
          "X-Frame-Options": pdf ? "SAMEORIGIN" : "DENY",
          "X-Content-Type-Options": "nosniff",
          ...(pdf ? { "Content-Disposition": "inline" } : {}),
        },
      });
    } catch (error) {
      if (error instanceof GithubError) {
        return new Response(error.message, { status: error.status });
      }
      return new Response("Unexpected server error", { status: 500 });
    }
  },
);
