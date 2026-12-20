import "server-only";

import { githubJson } from "./client";
import type { PathCommit } from "./types";

export type { PathCommit };

// A note's history, used to answer one question at save time: has anything
// been committed to this path since the version I am editing?
//
// The blob SHA guard answers a narrower question — "is the blob I am replacing
// still the branch's?" — and GitHub enforces it for us. It is necessary and it
// is not sufficient, because a client can hold a SHA that is perfectly current
// and yet belong to a version it never showed anyone. That is exactly how a
// save could overwrite another device's work: the page re-read the note in the
// background, took the newer SHA, and kept the older text.
//
// Anchoring to a commit closes that off from the other side. The client says
// which commit its text came from; the server asks git what has happened to
// the path since. There is no way to hold a commit you were never shown.

type CommitsResponse = {
  sha: string;
  commit?: {
    message?: string;
    author?: { name?: string; date?: string } | null;
    committer?: { name?: string; date?: string } | null;
  };
  author?: { login?: string } | null;
}[];

/**
 * How many commits back we are willing to look. A base more than this many
 * commits old is one we cannot speak about — see `known` below.
 */
const MAX_LOOKBACK = 30;

export type HistorySince = {
  /**
   * Whether the answer means anything. False when `since` was not found in the
   * commits we looked at — it may be older than MAX_LOOKBACK, on another
   * branch, garbage-collected after an amend, or simply not visible yet
   * through GitHub's eventually-consistent reads. The caller must fall back to
   * the blob guard rather than refuse the save: a check that cannot answer is
   * not a reason to stop somebody writing.
   */
  known: boolean;
  /** Commits that touched `path` after `since`, newest first. */
  newer: PathCommit[];
};

function toPathCommit(entry: CommitsResponse[number]): PathCommit {
  const author = entry.commit?.author ?? entry.commit?.committer ?? null;
  return {
    sha: entry.sha,
    message: (entry.commit?.message ?? "").split("\n")[0],
    author: entry.author?.login ?? author?.name ?? null,
    date: author?.date ?? null,
  };
}

/**
 * What has been committed to `path` since commit `since`.
 *
 * GitHub returns a path's commits newest-first, so "since" is a matter of
 * walking until we recognise our own base. Everything passed on the way is a
 * change to this note that the client has not seen.
 */
export async function commitsSincePath(
  token: string,
  owner: string,
  repo: string,
  branch: string,
  path: string,
  since: string,
): Promise<HistorySince> {
  const query = new URLSearchParams({
    sha: branch,
    path,
    per_page: String(MAX_LOOKBACK),
  });
  const commits = await githubJson<CommitsResponse>(
    token,
    `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/commits?${query}`,
  );

  const newer: PathCommit[] = [];
  for (const entry of commits) {
    if (entry.sha === since) return { known: true, newer };
    newer.push(toPathCommit(entry));
  }
  return { known: false, newer: [] };
}

/**
 * A note's recent commits, newest first — what changed it, when, and by whom.
 *
 * The same `commits?path=` read the guard above uses, asked the other way
 * round: not "has anything landed since X" but "what has happened here".
 */
export async function recentCommitsForPath(
  token: string,
  owner: string,
  repo: string,
  branch: string,
  path: string,
  limit = 10,
): Promise<PathCommit[]> {
  const query = new URLSearchParams({
    sha: branch,
    path,
    per_page: String(Math.max(1, Math.min(limit, MAX_LOOKBACK))),
  });
  const commits = await githubJson<CommitsResponse>(
    token,
    `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/commits?${query}`,
  );
  return commits.map(toPathCommit);
}

/** The commit a note's current content came from, or null if there is none. */
export async function lastCommitForPath(
  token: string,
  owner: string,
  repo: string,
  branch: string,
  path: string,
): Promise<string | null> {
  const query = new URLSearchParams({ sha: branch, path, per_page: "1" });
  const commits = await githubJson<CommitsResponse>(
    token,
    `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/commits?${query}`,
  );
  return commits[0]?.sha ?? null;
}
