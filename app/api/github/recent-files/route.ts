import { createHash } from "node:crypto";

import { githubJson } from "@/lib/github/client";
import { githubErrorResponse } from "@/lib/github/errors";
import { enforceRateLimit, rateLimitResponse } from "@/lib/security/rate-limit";
import { withWorkspaceRoute } from "@/lib/security/route";

// Number of recent commits to inspect when building per-file timestamps.
//
// Each one costs a call — GitHub will list a hundred commits in a single
// request but tells you which files they touched only one commit at a time —
// so this number *is* the request count, and raising it is the only way to
// reach further back. 100 is one page of the list endpoint, double the reach
// it had, with the per-user budget below halved to pay for it.
//
// It does not make the sort complete, and nothing tuned here would: a vault
// whose notes arrived in one import has one commit for hundreds of files, and
// everything older than this window stays undated however far it reaches. The
// board says so under the toolbar rather than pretending otherwise.
const COMMIT_LIMIT = 100;
const COMMIT_CONCURRENCY = 8;

// One request fans out into ~COMMIT_LIMIT+1 GitHub API calls, so this route is
// the cheapest amplification target in the app (VAULT-007). Cache results per
// user+repo+ref and budget the cache misses per user — the budget moves with
// the limit above, so the worst case per minute stays where it was.
const CACHE_TTL_MS = 60_000;
const RATE_LIMIT = 5;
const RATE_WINDOW_MS = 60_000;

/**
 * `files`: each path's last commit date. `added`: the date a path was added,
 * for the paths whose creation is inside the commits read. `since`: the date
 * of the oldest commit read when the history goes further back, so a caller
 * knows how far the two maps reach (null: they cover the whole history).
 */
type CachePayload = {
  ref: string;
  files: Record<string, string>;
  added: Record<string, string>;
  since: string | null;
};
const resultCache = new Map<string, { expires: number; payload: CachePayload }>();

type CommitListEntry = {
  sha: string;
  commit: { committer?: { date?: string }; author?: { date?: string } };
};

type CommitDetail = {
  files?: { filename: string; previous_filename?: string; status?: string }[];
  commit: { committer?: { date?: string }; author?: { date?: string } };
};

// Returns a map of file path → ISO timestamp of the most recent commit that
// touched that file. Only files modified within the last COMMIT_LIMIT commits
// are included; unseen files are absent (caller treats them as oldest).
export const GET = withWorkspaceRoute(
  { access: "read", target: "query" },
  async ({ token, jwt, owner, repo, branch, meta }) => {
    const ref = branch || meta!.default_branch;

    try {
      // Serve from cache before consuming the per-user budget; cache keys are
      // scoped to the token so users never see each other's data.
      //
      // This route keeps its own rate-limit call rather than declaring one on
      // the wrapper: the wrapper budgets before the handler runs, and here a
      // cache hit is deliberately meant to cost nothing (#470).
      const tokenHash = createHash("sha256").update(token).digest("hex");
      const cacheKey = `${tokenHash}:${meta!.id}@${ref}`;
      const cached = resultCache.get(cacheKey);
      if (cached && cached.expires > Date.now()) {
        return Response.json(cached.payload);
      }

      const limiterKey = `recent-files:${jwt.githubId ?? jwt.githubLogin ?? "unknown"}`;
      const limit = await enforceRateLimit(limiterKey, RATE_LIMIT, RATE_WINDOW_MS);
      if (!limit.ok) return rateLimitResponse(limit.retryAfterSeconds);

      const commits = await githubJson<CommitListEntry[]>(
        token,
        `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(
          repo,
        )}/commits?sha=${encodeURIComponent(ref)}&per_page=${COMMIT_LIMIT}`,
      );

      const files: Record<string, string> = {};
      const added: Record<string, string> = {};

      // Walk commits newest-first; the first commit that mentions a path "wins".
      for (let i = 0; i < commits.length; i += COMMIT_CONCURRENCY) {
        const slice = commits.slice(i, i + COMMIT_CONCURRENCY);
        const details = await Promise.all(
          slice.map((c) =>
            githubJson<CommitDetail>(
              token,
              `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(
                repo,
              )}/commits/${c.sha}`,
            ).catch(() => null),
          ),
        );

        slice.forEach((commit, idx) => {
          const detail = details[idx];
          if (!detail) return;
          const date =
            detail.commit.committer?.date ??
            detail.commit.author?.date ??
            commit.commit.committer?.date ??
            commit.commit.author?.date;
          if (!date) return;
          for (const file of detail.files ?? []) {
            if (!file.filename) continue;
            // Newest wins — only set if unseen.
            if (!(file.filename in files)) files[file.filename] = date;
            // Newest first too, so a path deleted and added again is dated by
            // its latest creation.
            if (file.status === "added" && !(file.filename in added)) {
              added[file.filename] = date;
            }
          }
        });
      }

      const oldest = commits[commits.length - 1];
      const since =
        commits.length >= COMMIT_LIMIT
          ? (oldest?.commit.committer?.date ?? oldest?.commit.author?.date ?? null)
          : null;
      const payload: CachePayload = { ref, files, added, since };
      resultCache.set(cacheKey, { expires: Date.now() + CACHE_TTL_MS, payload });
      if (resultCache.size > 1_000) {
        const now = Date.now();
        for (const [k, v] of resultCache) {
          if (v.expires <= now) resultCache.delete(k);
        }
      }

      return Response.json(payload);
    } catch (error) {
      return githubErrorResponse(error);
    }
  },
);
