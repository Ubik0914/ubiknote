import "server-only";

import { githubJson } from "./client";
import { putFileContent, type WriteResult } from "./file";

export type AmendResult = WriteResult & { amended: boolean };

type RefResponse = { object: { sha: string } };
type CommitResponse = { tree: { sha: string }; parents: { sha: string }[] };
type BlobResponse = { sha: string };
type TreeResponse = { sha: string };

/**
 * Writes `content` to `path`, amending the caller's own previous commit
 * (`parentCommitSha`) instead of stacking a new one on top of it — used to
 * coalesce consecutive silent autosaves into a single commit rather than
 * spamming the workspace's history with one commit per idle-pause. This trades a
 * few extra sequential GitHub API calls per amended save for a much cleaner
 * commit history; it does not reduce per-save latency.
 *
 * Falls back to a normal Contents API commit (`putFileContent`, guarded by
 * `fallbackSha` the usual optimistic-concurrency way) whenever amending isn't
 * possible or safe:
 *   - `parentCommitSha` is null (nothing to amend onto yet),
 *   - the branch has moved since (someone else committed — another device, a
 *     manual edit on GitHub, another tab — so we must never overwrite work
 *     that isn't ours),
 *   - the target repo has "no force pushes" branch protection, or any other
 *     step of the amend sequence fails for any reason (network hiccup, a 404
 *     because the commit was since gc'd, …).
 * The fallback keeps every save correct even when the optimization can't
 * apply — amending is strictly a "nice to have" on top of the always-safe path.
 */
export async function amendOrAppendFile(
  token: string,
  owner: string,
  repo: string,
  branch: string,
  path: string,
  content: string,
  message: string,
  parentCommitSha: string | null,
  fallbackSha: string | null,
): Promise<AmendResult> {
  if (parentCommitSha) {
    const amended = await tryAmend(
      token,
      owner,
      repo,
      branch,
      path,
      content,
      message,
      parentCommitSha,
    );
    if (amended) return { ...amended, amended: true };
  }
  const result = await putFileContent(
    token,
    owner,
    repo,
    path,
    content,
    message,
    branch,
    fallbackSha,
  );
  return { ...result, amended: false };
}

async function tryAmend(
  token: string,
  owner: string,
  repo: string,
  branch: string,
  path: string,
  content: string,
  message: string,
  parentCommitSha: string,
): Promise<WriteResult | null> {
  const repoPath = `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}`;
  const refPath = `${repoPath}/git/refs/heads/${encodeURIComponent(branch)}`;
  const refReadPath = `${repoPath}/git/ref/heads/${encodeURIComponent(branch)}`;

  try {
    // Three requests that need nothing from each other, so they go together.
    // This is the whole of the latency win in here, and it lands on the path
    // an autosave takes every few seconds while somebody is typing:
    //
    //   - the ref, which must still be exactly where our last save left it:
    //     someone else (another device, a manual edit on GitHub, another tab)
    //     may have committed since, and we must never amend over work that
    //     isn't ours;
    //   - the commit being amended, whose tree is the base for the new one and
    //     whose own parent(s) become the replacement's parent(s) — that is
    //     what makes this a true amend (replace) rather than a stack (append);
    //   - the new blob, which is addressed by its content and references
    //     nothing at all.
    //
    // #369 deliberately read the ref on its own, first, so that bailing here
    // created nothing. Overlapping it instead is an explicit decision by the
    // repository's owner, taken with the costs measured: the amending save
    // drops from 866ms to 746ms at 120ms per call, and a save that bails pays
    // for two calls it did not need.
    //
    // What that waste is worth knowing about: a read, and a blob nothing
    // points at. An unreferenced blob is invisible — it is in no tree, so it
    // is in no commit and on no branch — and git collects it. This function
    // already left them behind whenever a later step failed. Nothing reaches
    // the branch: the ref is checked here, and again immediately before the
    // one call that moves it.
    const [ref, commit, blob] = await Promise.all([
      githubJson<RefResponse>(token, refReadPath),
      githubJson<CommitResponse>(
        token,
        `${repoPath}/git/commits/${parentCommitSha}`,
      ),
      githubJson<BlobResponse>(token, `${repoPath}/git/blobs`, {
        method: "POST",
        body: {
          content: Buffer.from(content, "utf-8").toString("base64"),
          encoding: "base64",
        },
      }),
    ]);
    if (ref.object.sha !== parentCommitSha) return null;

    const tree = await githubJson<TreeResponse>(token, `${repoPath}/git/trees`, {
      method: "POST",
      body: {
        base_tree: commit.tree.sha,
        tree: [{ path, mode: "100644", type: "blob", sha: blob.sha }],
      },
    });

    const newCommit = await githubJson<{ sha: string }>(
      token,
      `${repoPath}/git/commits`,
      {
        method: "POST",
        body: {
          message,
          tree: tree.sha,
          parents: commit.parents.map((p) => p.sha),
        },
      },
    );

    // Re-check right before the force-update to keep the check→write race
    // window as tight as possible. GitHub's ref API has no atomic
    // compare-and-swap, so this can never be made fully race-free — an
    // accepted, minimized risk (mirrors the best-effort posture documented
    // for the rest of this GitHub-as-backend design).
    const recheck = await githubJson<RefResponse>(token, refReadPath);
    if (recheck.object.sha !== parentCommitSha) return null;

    await githubJson(token, refPath, {
      method: "PATCH",
      body: { sha: newCommit.sha, force: true },
    });

    return {
      commitSha: newCommit.sha,
      contentSha: blob.sha,
      githubRequestId: null,
    };
  } catch {
    // Any failure here (network hiccup, branch protection blocking force
    // pushes, a stale/gc'd commit, …) just means we didn't amend — the caller
    // falls back to a normal, always-safe append commit.
    return null;
  }
}
