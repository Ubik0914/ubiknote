import { createHash } from "node:crypto";

import { githubJson } from "@/lib/github/client";
import { githubErrorResponse } from "@/lib/github/errors";
import { enforceRateLimit, rateLimitResponse } from "@/lib/security/rate-limit";
import { withWorkspaceRoute } from "@/lib/security/route";

// The dates of a year of commits, for the activity graph on the workspace home.
//
// Commits rather than files: in a notes repository a commit is a save, and a
// list of commits is one GitHub call per hundred of them, where per-file
// detail (as recent-files reads it) is one call per commit. A year of a busy
// vault is a few hundred commits, so this is a handful of calls; it stops at
// MAX_PAGES and says so rather than walking an unbounded history.
//
// Only timestamps go back. The client buckets them into its own local days —
// a commit at 23:30 in Tokyo belongs to that day there, not to the UTC one.

const PAGE_SIZE = 100;
const MAX_PAGES = 10;
const DAYS = 371;

const CACHE_TTL_MS = 10 * 60_000;
const RATE_LIMIT = 10;
const RATE_WINDOW_MS = 60_000;

type Payload = { ref: string; dates: string[]; truncated: boolean };
const cache = new Map<string, { expires: number; payload: Payload }>();

type CommitListEntry = {
  commit: { committer?: { date?: string }; author?: { date?: string } };
};

export const GET = withWorkspaceRoute(
  { access: "read", target: "query" },
  async ({ token, jwt, owner, repo, branch, meta }) => {
    const ref = branch || meta!.default_branch;
    try {
      const tokenHash = createHash("sha256").update(token).digest("hex");
      const key = `${tokenHash}:${meta!.id}@${ref}`;
      const hit = cache.get(key);
      if (hit && hit.expires > Date.now()) return Response.json(hit.payload);

      const limit = await enforceRateLimit(
        `activity:${jwt.githubId ?? jwt.githubLogin ?? "unknown"}`,
        RATE_LIMIT,
        RATE_WINDOW_MS,
      );
      if (!limit.ok) return rateLimitResponse(limit.retryAfterSeconds);

      const since = new Date(Date.now() - DAYS * 86_400_000).toISOString();
      const base =
        `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/commits` +
        `?sha=${encodeURIComponent(ref)}&since=${encodeURIComponent(since)}&per_page=${PAGE_SIZE}`;
      const dates: string[] = [];
      let truncated = false;
      for (let page = 1; page <= MAX_PAGES; page++) {
        const commits = await githubJson<CommitListEntry[]>(token, `${base}&page=${page}`);
        for (const c of commits) {
          const date = c.commit.committer?.date ?? c.commit.author?.date;
          if (date) dates.push(date);
        }
        if (commits.length < PAGE_SIZE) break;
        if (page === MAX_PAGES) truncated = true;
      }

      const payload: Payload = { ref, dates, truncated };
      cache.set(key, { expires: Date.now() + CACHE_TTL_MS, payload });
      if (cache.size > 1_000) {
        const now = Date.now();
        for (const [k, v] of cache) if (v.expires <= now) cache.delete(k);
      }
      return Response.json(payload);
    } catch (error) {
      return githubErrorResponse(error);
    }
  },
);
