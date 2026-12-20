import type { NextRequest } from "next/server";

import { githubErrorResponse } from "@/lib/github/errors";
import { recentCommitsForPath } from "@/lib/github/history";
import { withGithubTrace } from "@/lib/github/trace";
import { withWorkspaceRoute } from "@/lib/security/route";
import { safeRepoPath } from "@/lib/workspace/path";

// A note's versions: the commits that touched it, newest first, for the
// version history (components/note-history.tsx). Each version's text is read
// through /api/github/file with the commit as its `ref`, so this only lists.
// Read access is enough, as for reading the note itself. The session, token
// and repository checks are the wrapper's (lib/security/route.ts, #470).
const handleGet = withWorkspaceRoute(
  { access: "read", target: "query" },
  async ({ token, owner, repo, branch, searchParams }) => {
    const rawPath = searchParams.get("path");
    if (!branch || !rawPath) {
      return Response.json({ error: "owner, repo, branch and path are required" }, { status: 400 });
    }
    const path = safeRepoPath(rawPath);
    if (!path) return Response.json({ error: "Invalid path" }, { status: 400 });
    const limit = Number(searchParams.get("limit") ?? 30);

    try {
      const commits = await recentCommitsForPath(
        token,
        owner,
        repo,
        branch,
        path,
        Number.isFinite(limit) ? limit : 30,
      );
      return Response.json({ commits });
    } catch (error) {
      return githubErrorResponse(error);
    }
  },
);

export async function GET(request: NextRequest) {
  return withGithubTrace("api:history.GET", () => handleGet(request));
}
