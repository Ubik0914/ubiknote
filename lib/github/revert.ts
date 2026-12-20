import "server-only";

import { GithubError, githubJson } from "./client";
import { isFolderMarker, isProtectedPath } from "../workspace/path";

// Same generosity as the directory-op cap in batch.ts: reverts re-use
// existing blob SHAs, so no content is uploaded.
const MAX_REVERT_FILES = 1000;

type TreeResponse = {
  tree: { path: string; mode: string; type: string; sha: string }[];
  truncated: boolean;
};

type CommitResponse = {
  sha: string;
  message: string;
  tree: { sha: string };
  parents: { sha: string }[];
};

export type RevertedPath = { path: string; action: "restore" | "delete" };

/**
 * Undoes a workspace commit: creates a new commit on top of the current branch
 * head that puts every path the given commit touched back to its state in
 * that commit's parent. Used for "Undo" after note/folder deletions — no
 * client-side content snapshot needed, works for any folder size, and is
 * itself a plain commit (safe history, no force pushes).
 *
 * Refuses to touch protected paths, so it can only revert what the workspace
 * write APIs could have produced in the first place.
 */
export async function revertCommit(
  token: string,
  owner: string,
  repo: string,
  branch: string,
  commitSha: string,
): Promise<{ committed: boolean; commitSha?: string; reverted: RevertedPath[] }> {
  const repoPath = `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}`;

  const commit = await githubJson<CommitResponse>(
    token,
    `${repoPath}/git/commits/${commitSha}`,
  );
  if (commit.parents.length !== 1) {
    // Merge commits (or the root commit) have no single "before" state.
    throw new GithubError(422, "Only ordinary single-parent commits can be undone.");
  }
  const parent = await githubJson<CommitResponse>(
    token,
    `${repoPath}/git/commits/${commit.parents[0].sha}`,
  );

  const [commitTree, parentTree] = await Promise.all([
    githubJson<TreeResponse>(
      token,
      `${repoPath}/git/trees/${commit.tree.sha}?recursive=1`,
    ),
    githubJson<TreeResponse>(
      token,
      `${repoPath}/git/trees/${parent.tree.sha}?recursive=1`,
    ),
  ]);
  if (commitTree.truncated || parentTree.truncated) {
    throw new GithubError(422, "Repository tree is too large to undo this commit.");
  }

  const blobs = (t: TreeResponse) =>
    new Map(
      t.tree
        .filter((e) => e.type === "blob")
        .map((e) => [e.path, { sha: e.sha, mode: e.mode }]),
    );
  const after = blobs(commitTree);
  const before = blobs(parentTree);

  // Paths the commit touched, mapped back to their pre-commit state.
  const changed: {
    path: string;
    mode: string;
    sha: string | null; // null = the commit added it, so undo deletes it
  }[] = [];
  for (const [path, was] of before) {
    const now = after.get(path);
    if (!now || now.sha !== was.sha || now.mode !== was.mode) {
      changed.push({ path, mode: was.mode, sha: was.sha });
    }
  }
  for (const [path, now] of after) {
    if (!before.has(path)) {
      changed.push({ path, mode: now.mode, sha: null });
    }
  }

  if (changed.length === 0) return { committed: false, reverted: [] };
  if (changed.length > MAX_REVERT_FILES) {
    throw new GithubError(
      422,
      `Commit touches too many files to undo (max ${MAX_REVERT_FILES}).`,
    );
  }
  for (const entry of changed) {
    // The workspace write APIs never touch protected paths, so a commit that did
    // cannot have come from them — refuse rather than becoming a way to
    // rewrite CI config or dotfiles.
    if (isProtectedPath(entry.path) && !isFolderMarker(entry.path)) {
      throw new GithubError(
        422,
        "This commit changes protected files and can't be undone from the app.",
      );
    }
  }

  // Apply the pre-commit state on top of the *current* head, so an undo
  // doesn't wipe out unrelated edits made since the deletion.
  const ref = await githubJson<{ object: { sha: string } }>(
    token,
    `${repoPath}/git/ref/heads/${encodeURIComponent(branch)}`,
  );
  const headSha = ref.object.sha;
  const headCommit = await githubJson<CommitResponse>(
    token,
    `${repoPath}/git/commits/${headSha}`,
  );

  let entries = changed;
  if (changed.some((e) => e.sha === null)) {
    // Deletion entries for paths missing from the head tree make the trees
    // API fail — drop those (already gone means nothing to undo).
    const headTree = await githubJson<TreeResponse>(
      token,
      `${repoPath}/git/trees/${headCommit.tree.sha}?recursive=1`,
    );
    if (headTree.truncated) {
      throw new GithubError(422, "Repository tree is too large to undo this commit.");
    }
    const headPaths = new Set(
      headTree.tree.filter((e) => e.type === "blob").map((e) => e.path),
    );
    entries = changed.filter((e) => e.sha !== null || headPaths.has(e.path));
    if (entries.length === 0) return { committed: false, reverted: [] };
  }

  const newTree = await githubJson<{ sha: string }>(
    token,
    `${repoPath}/git/trees`,
    {
      method: "POST",
      body: {
        base_tree: headCommit.tree.sha,
        tree: entries.map((e) => ({
          path: e.path,
          mode: e.mode,
          type: "blob",
          sha: e.sha,
        })),
      },
    },
  );
  if (newTree.sha === headCommit.tree.sha) {
    return { committed: false, reverted: [] };
  }

  const firstLine = commit.message.split("\n")[0];
  const revert = await githubJson<{ sha: string }>(
    token,
    `${repoPath}/git/commits`,
    {
      method: "POST",
      body: {
        message: `Undo "${firstLine}"`,
        tree: newTree.sha,
        parents: [headSha],
      },
    },
  );

  await githubJson(
    token,
    `${repoPath}/git/refs/heads/${encodeURIComponent(branch)}`,
    { method: "PATCH", body: { sha: revert.sha } },
  );

  return {
    committed: true,
    commitSha: revert.sha,
    reverted: entries.map((e) => ({
      path: e.path,
      action: e.sha === null ? "delete" : "restore",
    })),
  };
}
