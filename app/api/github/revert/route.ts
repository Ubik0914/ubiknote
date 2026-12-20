import { githubErrorResponse } from "@/lib/github/errors";
import { revertCommit } from "@/lib/github/revert";
import { withWorkspaceRoute } from "@/lib/security/route";

// Shares the per-user write budget with /api/github/file and /api/github/batch.
const WRITE_LIMIT = 30;
const WRITE_WINDOW_MS = 60_000;

type Body = {
  owner?: string;
  repo?: string;
  branch?: string;
  commitSha?: string;
};

// Undoes a workspace commit (see lib/github/revert.ts): powers the Undo action
// after note/folder deletions without client-side content snapshots. The
// preamble — same origin, session, token, write budget, strict repo access, a
// writable branch — is the wrapper's (lib/security/route.ts, #470).
export const POST = withWorkspaceRoute<Body>(
  {
    access: "write",
    target: "body",
    rateLimit: { prefix: "write", limit: WRITE_LIMIT, windowMs: WRITE_WINDOW_MS },
  },
  async ({ token, body, owner, repo, branch, audit }) => {
    const { commitSha } = body;
    if (!branch || !commitSha) {
      return Response.json(
        { error: "owner, repo, branch and commitSha are required" },
        { status: 400 },
      );
    }
    if (!/^[0-9a-f]{7,40}$/i.test(commitSha)) {
      return Response.json({ error: "Invalid commitSha" }, { status: 400 });
    }

    try {
      const result = await revertCommit(token, owner, repo, branch, commitSha);

      if (result.committed) {
        for (const entry of result.reverted) {
          audit({
            branch,
            path: entry.path,
            op: entry.action === "delete" ? "delete" : "put",
            commit_sha: result.commitSha ?? null,
          });
        }
      }

      return Response.json({
        ok: true,
        committed: result.committed,
        commitSha: result.commitSha,
      });
    } catch (error) {
      return githubErrorResponse(error);
    }
  },
);
