import "server-only";

import { GithubError } from "./client";
import { isGitStorageBusy } from "./git-busy";

/** Maps a thrown error to a JSON Response with an appropriate status code. */
export function githubErrorResponse(error: unknown): Response {
  if (error instanceof GithubError) {
    // Rate limiting comes back from GitHub as 403/429; report it as a 429 with
    // a Retry-After so it is not mistaken for a permissions problem.
    if (error.rateLimited) {
      const headers: Record<string, string> = {};
      if (error.retryAfterSeconds !== undefined) {
        headers["Retry-After"] = String(error.retryAfterSeconds);
      }
      return Response.json(
        {
          error:
            "GitHub rate limit reached. Please wait a moment and try again.",
        },
        { status: 429, headers },
      );
    }

    // GitHub's git storage refusing a write for a moment, still refusing
    // after the retries (lib/github/git-busy.ts). Its own message names an
    // internal class, which tells the person saving nothing they can act on.
    if (isGitStorageBusy(error.message)) {
      return Response.json(
        { error: "GitHub couldn't write the change just now. Wait a moment and save again." },
        { status: 503 },
      );
    }

    const message =
      error.status === 403
        ? "Access forbidden. The GitHub App may not be connected to this repository, or its permissions are insufficient. Check the app's repository access in your GitHub settings."
        : error.status === 404
          ? "Not found. The repository, branch, or file may not exist or be inaccessible."
          : error.status === 401
            ? "GitHub authentication failed. Please sign in again."
            : error.message;
    return Response.json({ error: message }, { status: error.status });
  }
  return Response.json({ error: "Unexpected server error." }, { status: 500 });
}
