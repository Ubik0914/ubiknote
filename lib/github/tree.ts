import "server-only";

import { cache } from "react";

import { githubJson } from "./client";
import type { GithubRepo, GithubTreeResponse } from "./types";

/** Fetches repository metadata (used for the default branch). */
export async function getRepo(
  token: string,
  owner: string,
  repo: string,
): Promise<GithubRepo> {
  return githubJson<GithubRepo>(
    token,
    `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}`,
  );
}

/**
 * Recursively fetches the git tree for a branch. Returns the flat entry list.
 *
 * One recursive call answers almost every repository. GitHub cuts that answer
 * off past 100,000 entries or 7 MB and marks it `truncated` (#887); then the
 * tree is read again folder by folder (`completeTree`), so a very large
 * repository still lists every note. `truncated` stays set only if even that
 * stopped short.
 *
 * Memoised with React's `cache` for the length of one render pass, because
 * opening a note renders two components that both need the tree: the workspace
 * layout (for the sidebar) and the note page (for the backlinks and the
 * next/previous links). They are separate React subtrees, so neither can hand
 * the other a value, and the result was two identical `git/trees?recursive=1`
 * calls — the single most expensive read in the app — on every note view.
 *
 * `cache` deduplicates "within a single render pass"
 * (node_modules/next/dist/docs/01-app/02-guides/caching-without-cache-components.md,
 * "Deduplicating requests"), so this is not a cache in the ordinary sense:
 * nothing is shared between requests, and the next page view refetches. The
 * token stays part of the memo key along with owner/repo/branch — one request
 * only ever carries one token, so it costs nothing, and it means a shared
 * store could never serve one user's tree to another.
 *
 * Callers outside a render (route handlers, MCP tools) each read the tree once
 * per request, so for them this is a no-op either way.
 */
export const getTree = cache(
  async (
    token: string,
    owner: string,
    repo: string,
    branch: string,
  ): Promise<GithubTreeResponse> => {
    const read: TreeReader = (ref, recursive) =>
      githubJson<GithubTreeResponse>(
        token,
        `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(
          repo,
        )}/git/trees/${encodeURIComponent(ref)}${recursive ? "?recursive=1" : ""}`,
      );
    const whole = await read(branch, true);
    return whole.truncated ? completeTree(read, branch) : whole;
  },
);

/** Reads one tree object, by SHA or ref, recursively or one level deep. */
export type TreeReader = (ref: string, recursive: boolean) => Promise<GithubTreeResponse>;

/** How many tree reads a completion may make before it gives up (and says so). */
export const MAX_TREE_READS = 600;
const PARALLEL_READS = 8;

/**
 * The whole tree of `ref`, read folder by folder: the top level, then each
 * folder recursively in one call, and any folder still too large for that
 * one level at a time. Paths come back relative to the root, as one
 * recursive read would have given them. `truncated` is true only when the
 * read budget ran out first.
 */
export async function completeTree(read: TreeReader, ref: string): Promise<GithubTreeResponse> {
  let reads = 0;
  let shortOf = false;
  const out: GithubTreeResponse["tree"] = [];
  const top = await read(ref, false);
  reads += 1;

  // Folders still to read: [their path, their tree SHA].
  const queue: [string, string][] = [];
  const take = (prefix: string, entries: GithubTreeResponse["tree"]) => {
    for (const e of entries) {
      const path = prefix ? `${prefix}/${e.path}` : e.path;
      out.push({ ...e, path });
      if (e.type === "tree") queue.push([path, e.sha]);
    }
  };
  take("", top.tree);

  const readFolder = async ([path, sha]: [string, string]) => {
    if (reads >= MAX_TREE_READS) {
      shortOf = true;
      return;
    }
    reads += 1;
    const sub = await read(sha, true);
    if (!sub.truncated) {
      // Everything under it at once; its folders need no reading of their own.
      for (const e of sub.tree) out.push({ ...e, path: `${path}/${e.path}` });
      return;
    }
    // Too big even alone: one level of it, and its folders go in the queue.
    if (reads >= MAX_TREE_READS) {
      shortOf = true;
      return;
    }
    reads += 1;
    const level = await read(sha, false);
    take(path, level.tree);
  };

  while (queue.length > 0) {
    const batch = queue.splice(0, PARALLEL_READS);
    await Promise.all(batch.map(readFolder));
  }
  return { sha: top.sha, url: top.url, tree: out, truncated: shortOf };
}
