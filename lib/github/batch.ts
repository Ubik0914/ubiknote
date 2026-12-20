import "server-only";

import {
  GITHUB_API_VERSION,
  GithubError,
  githubJson,
} from "./client";
import { isFolderMarker, isProtectedPath } from "../workspace/path";
import { getFileSha } from "./file";
import { fetchWhileGitBusy } from "./git-busy";
import { GITHUB_API_URL } from "./hosts";
import { githubTraceEnabled, recordGithubCall } from "./trace";

export type BatchOp =
  // `ifAbsent` marks a put that is meant to create something new (a renamed
  // note's target, a fresh folder marker): it conflicts when the path already
  // exists instead of silently overwriting it.
  // `expectedSha` is the blob SHA the content being replaced was read at. The
  // write is refused when the note no longer has it — somebody else changed it
  // in between. Without one, a put overwrites whatever is there.
  | {
      kind: "put";
      path: string;
      content: string;
      ifAbsent?: boolean;
      expectedSha?: string;
    }
  | { kind: "delete"; path: string }
  | { kind: "move"; oldPath: string; newPath: string }
  // Renames / deletes a whole directory. Expanded server-side against the
  // base tree so clients don't have to enumerate every contained file (which
  // would hit the batch route's per-request operation cap on large folders).
  | { kind: "move-dir"; oldPath: string; newPath: string }
  | { kind: "delete-dir"; path: string };

// Cap on files touched by a single `move-dir` / `delete-dir` expansion.
// These ops upload no content (moves reuse existing blob SHAs, deletes only
// drop tree entries), so this can be far more generous than the per-request
// operation cap (VAULT-007) while still bounding the size of one commit.
const MAX_DIR_OP_FILES = 1000;

/**
 * How many blob uploads to have in flight at once. The search-index route uses
 * 8 for reads; writes get a little less room, since a batch is bounded at the
 * per-request operation cap anyway and there is no reason to lean on GitHub's
 * secondary rate limit for an edit a person is waiting on.
 */
const BLOB_CONCURRENCY = 5;

/**
 * Thrown when a move / move-dir target (or an `ifAbsent` put path) already
 * exists and the caller did not pass `overwrite`. Carries the conflicting
 * paths so the API can return a structured 409 and the client can offer an
 * explicit "overwrite?" choice instead of silently clobbering notes.
 */
export class BatchConflictError extends Error {
  constructor(public paths: string[]) {
    super(`Already exists: ${paths.join(", ")}`);
    this.name = "BatchConflictError";
  }
}

/**
 * Thrown when a put carried an `expectedSha` and the path no longer has it:
 * the note changed, or was deleted, since whoever is writing last read it.
 *
 * Separate from BatchConflictError because the answer is different. "Already
 * exists" is resolved by choosing to overwrite; this one means the content
 * being written was derived from a version that is gone, so the only safe
 * moves are to re-read and redo the edit, or to say so and stop.
 */
export class BatchStaleError extends Error {
  constructor(
    public paths: string[],
    /** What each path's blob SHA actually is now; null where it is gone. */
    public actual: Record<string, string | null>,
  ) {
    super(`Changed since it was read: ${paths.join(", ")}`);
    this.name = "BatchStaleError";
  }
}

type TreeEntry = {
  path: string;
  mode: string;
  type: "blob";
  sha: string | null;
};

/**
 * Commits a set of file operations as a single git commit via the Data API.
 * Returns `committed: false` when the resulting tree equals the base tree
 * (i.e. nothing actually changed), so callers don't push empty commits.
 * `expandedMoves` / `expandedDeletes` list the per-file operations produced
 * by `move-dir` / `delete-dir` so callers can audit every affected path.
 * `skippedPaths` lists files those expansions deliberately left in place
 * (protected paths) so the UI can tell the user the folder wasn't moved or
 * deleted in its entirety.
 */
export async function commitBatch(
  token: string,
  owner: string,
  repo: string,
  branch: string,
  message: string,
  ops: BatchOp[],
  opts?: {
    overwrite?: boolean;
    /**
     * SHA of a commit this caller itself just created on this branch. When the
     * branch is still exactly there, the batch replaces that commit instead of
     * stacking on top of it — the same coalescing `lib/github/amend.ts` does
     * for single-file autosaves, so a rename that follows a note's own
     * autosaves lands in one commit with them rather than beside them.
     * Ignored the moment anything else has committed since, so this can never
     * overwrite work that isn't ours.
     */
    amendCommitSha?: string;
  },
): Promise<{
  committed: boolean;
  commitSha?: string;
  /** True when the commit replaced `amendCommitSha` rather than appending. */
  amended?: boolean;
  expandedMoves: { oldPath: string; newPath: string }[];
  expandedDeletes: string[];
  skippedPaths: string[];
}> {
  const expandedMoves: { oldPath: string; newPath: string }[] = [];
  const expandedDeletes: string[] = [];
  const skippedPaths: string[] = [];
  if (ops.length === 0) {
    return { committed: false, expandedMoves, expandedDeletes, skippedPaths };
  }

  const ref = await githubJson<{ object: { sha: string } }>(
    token,
    `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(
      repo,
    )}/git/ref/heads/${encodeURIComponent(branch)}`,
  );
  const headSha = ref.object.sha;

  const headCommit = await githubJson<{
    tree: { sha: string };
    parents: { sha: string }[];
  }>(
    token,
    `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(
      repo,
    )}/git/commits/${headSha}`,
  );
  const baseTreeSha = headCommit.tree.sha;

  // Amend only while the branch still points at the exact commit the caller
  // made. If anything else has landed since, silently fall back to appending —
  // never rewrite someone else's commit.
  const amending = opts?.amendCommitSha === headSha;
  // Replacing a commit means inheriting its parents; appending means parenting
  // onto it. HEAD's tree is the base either way, so the ops apply on top of
  // what that commit already contains.
  const commitParents = amending
    ? headCommit.parents.map((c) => c.sha)
    : [headSha];

  // Directory ops need to know what lives under the folder, and conflict
  // detection needs to know which target paths already exist; one recursive
  // tree fetch covers both for the whole batch.
  const hasDirOps = ops.some(
    (op) => op.kind === "move-dir" || op.kind === "delete-dir",
  );
  const checkConflicts =
    opts?.overwrite !== true &&
    ops.some(
      (op) =>
        op.kind === "move" ||
        op.kind === "move-dir" ||
        (op.kind === "put" && op.ifAbsent === true),
    );
  // A guarded put needs to know what the path's blob SHA is now. The base tree
  // carries every one of them, so asking for it answers the whole batch at
  // once — and `overwrite` must not switch the guard off: it means "replace
  // what is there", not "replace something else's work".
  const guarded = ops.filter(
    (op): op is Extract<BatchOp, { kind: "put" }> =>
      op.kind === "put" && typeof op.expectedSha === "string",
  );
  let baseTreeBlobs: { path: string; mode: string; sha: string }[] | null = null;
  let basePaths: Set<string> | null = null;
  if (hasDirOps || checkConflicts || guarded.length > 0) {
    const baseTree = await githubJson<{
      tree: { path: string; mode: string; type: string; sha: string }[];
      truncated: boolean;
    }>(
      token,
      `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(
        repo,
      )}/git/trees/${baseTreeSha}?recursive=1`,
    );
    if (baseTree.truncated) {
      if (hasDirOps) {
        throw new GithubError(
          422,
          "Repository tree is too large for folder operations.",
        );
      }
      // Tree too large to verify conflicts — proceed without the check
      // rather than blocking renames entirely (pre-conflict-check behavior).
    } else {
      baseTreeBlobs = baseTree.tree.filter((entry) => entry.type === "blob");
      basePaths = new Set(baseTree.tree.map((entry) => entry.path));
    }
  }

  // Every blob in the base tree, by path. Both the guard below and the moves
  // further down need the same answer, and this is the one place that has it.
  const baseShaByPath = new Map<string, string>();
  for (const entry of baseTreeBlobs ?? []) baseShaByPath.set(entry.path, entry.sha);

  if (checkConflicts && basePaths) {
    const conflicts: string[] = [];
    for (const op of ops) {
      if (op.kind === "put" && op.ifAbsent === true && basePaths.has(op.path)) {
        conflicts.push(op.path);
      } else if (
        (op.kind === "move" || op.kind === "move-dir") &&
        op.newPath !== op.oldPath &&
        basePaths.has(op.newPath)
      ) {
        // For move-dir this also covers merging into an existing folder: the
        // target directory itself showing up in the base tree is a conflict.
        conflicts.push(op.newPath);
      }
    }
    if (conflicts.length > 0) throw new BatchConflictError(conflicts);
  }

  // The guard itself. It runs before anything is uploaded, so a refused write
  // leaves the repository untouched.
  //
  // `baseShaFor` reads the tree when there is one and falls back to asking for
  // the single path otherwise — a tree too large to come back whole is a
  // reason to spend one more call, not a reason to skip a check whose whole
  // job is to stop a write. getFileSha answers null for a path that is not
  // there, which is the right answer here: the note was deleted, and a write
  // guarded against a SHA it no longer has must not recreate it.
  if (guarded.length > 0) {
    const stale: string[] = [];
    const actual: Record<string, string | null> = {};
    for (const op of guarded) {
      const current = basePaths
        ? (baseShaByPath.get(op.path) ?? null)
        : await getFileSha(token, owner, repo, op.path, branch);
      if (current !== op.expectedSha) {
        stale.push(op.path);
        actual[op.path] = current;
      }
    }
    if (stale.length > 0) throw new BatchStaleError(stale, actual);
  }

  // Upload every new blob first, a few at a time, then build the tree from
  // the shas. The uploads used to happen inside the loop below, so a batch of
  // n new files took n round trips one after another — a folder rename or an
  // MCP write touching several notes paid for each of them in turn. They are
  // independent of each other and of everything else here: a blob POST is
  // content-addressed and references nothing, so order cannot matter.
  //
  // What does matter is the order of the *tree entries*, which GitHub applies
  // in sequence — so the loop below is unchanged and still walks `ops` in
  // order, reading each put's sha from this map rather than fetching it.
  //
  // A failure in any upload rejects the whole batch, exactly as the first
  // failing POST did before: nothing has been written to the repository at
  // this point, because the tree, commit and ref updates all come after.
  const blobShas = new Map<number, string>();
  const puts: { index: number; content: string }[] = [];
  for (const [index, op] of ops.entries()) {
    if (op.kind === "put") puts.push({ index, content: op.content });
  }
  for (let i = 0; i < puts.length; i += BLOB_CONCURRENCY) {
    const slice = puts.slice(i, i + BLOB_CONCURRENCY);
    const shas = await Promise.all(
      slice.map(({ content }) =>
        postJson<{ sha: string }>(
          token,
          `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/git/blobs`,
          {
            content: Buffer.from(content, "utf-8").toString("base64"),
            encoding: "base64",
          },
        ),
      ),
    );
    for (const [n, blob] of shas.entries()) {
      blobShas.set(slice[n].index, blob.sha);
    }
  }

  // A `move` needs the sha of the blob it is moving, and it was reading it
  // back one file at a time — so a three-note move paid three round trips for
  // shas the batch was already holding.
  //
  // Whenever conflicts are being checked the recursive base tree has been read
  // above, and every blob in it comes with its sha. That covers every move
  // that is not an explicit overwrite, which is every move the UI makes.
  // `move-dir` has always taken its shas from exactly there; a single-file
  // move asking GitHub again was the odd one out.
  //
  // It is also the more correct source. The base tree is pinned to the commit
  // this batch is building on, where `contents/…?ref=<branch>` is whatever the
  // branch says now — a different answer if anything landed in between.
  const moveShas = new Map<number, string>();
  const unknownSources: { index: number; path: string }[] = [];
  for (const [index, op] of ops.entries()) {
    if (op.kind !== "move" || op.oldPath === op.newPath) continue;
    const known = baseShaByPath.get(op.oldPath);
    if (known !== undefined) moveShas.set(index, known);
    else unknownSources.push({ index, path: op.oldPath });
  }

  // Left for the cases the base tree cannot answer: an overwriting batch, for
  // which no tree was read, and a tree too large to come back whole. Batched
  // rather than serial, and a missing source still throws exactly as it did.
  for (let i = 0; i < unknownSources.length; i += BLOB_CONCURRENCY) {
    const slice = unknownSources.slice(i, i + BLOB_CONCURRENCY);
    const files = await Promise.all(
      slice.map(({ path }) =>
        githubJson<{ sha: string }>(
          token,
          `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(
            repo,
          )}/contents/${encodePath(path)}?ref=${encodeURIComponent(branch)}`,
        ),
      ),
    );
    for (const [n, file] of files.entries()) {
      moveShas.set(slice[n].index, file.sha);
    }
  }

  const entries: TreeEntry[] = [];

  for (const [index, op] of ops.entries()) {
    if (op.kind === "put") {
      entries.push({
        path: op.path,
        mode: "100644",
        type: "blob",
        sha: blobShas.get(index)!,
      });
    } else if (op.kind === "delete") {
      entries.push({ path: op.path, mode: "100644", type: "blob", sha: null });
    } else if (op.kind === "move") {
      if (op.oldPath === op.newPath) continue;
      const sha = moveShas.get(index)!;
      entries.push({ path: op.newPath, mode: "100644", type: "blob", sha });
      entries.push({ path: op.oldPath, mode: "100644", type: "blob", sha: null });
    } else if (op.kind === "move-dir") {
      if (op.oldPath === op.newPath) continue;
      const contained = blobsUnder(baseTreeBlobs!, op.oldPath);
      for (const entry of contained) {
        const newPath = op.newPath + entry.path.slice(op.oldPath.length);
        // Never touch protected files (CI config, dotfiles, …): leave them at
        // the old path rather than let a folder rename move what a direct
        // move could not. `.meta` markers are workspace metadata and do move.
        if (
          (isProtectedPath(entry.path) && !isFolderMarker(entry.path)) ||
          (isProtectedPath(newPath) && !isFolderMarker(newPath))
        ) {
          skippedPaths.push(entry.path);
          continue;
        }
        entries.push({ path: newPath, mode: entry.mode, type: "blob", sha: entry.sha });
        entries.push({ path: entry.path, mode: entry.mode, type: "blob", sha: null });
        expandedMoves.push({ oldPath: entry.path, newPath });
      }
    } else {
      const contained = blobsUnder(baseTreeBlobs!, op.path);
      for (const entry of contained) {
        // Same protection rule as move-dir: a folder delete may not remove
        // what a direct delete could not.
        if (isProtectedPath(entry.path) && !isFolderMarker(entry.path)) {
          skippedPaths.push(entry.path);
          continue;
        }
        entries.push({ path: entry.path, mode: entry.mode, type: "blob", sha: null });
        expandedDeletes.push(entry.path);
      }
    }
  }

  if (entries.length === 0) {
    return { committed: false, expandedMoves, expandedDeletes, skippedPaths };
  }

  const newTree = await postJson<{ sha: string }>(
    token,
    `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/git/trees`,
    { base_tree: baseTreeSha, tree: entries },
  );

  if (newTree.sha === baseTreeSha) {
    return { committed: false, expandedMoves, expandedDeletes, skippedPaths };
  }

  const commit = await postJson<{ sha: string }>(
    token,
    `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/git/commits`,
    { message, tree: newTree.sha, parents: commitParents },
  );

  await patchJson(
    token,
    `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(
      repo,
    )}/git/refs/heads/${encodeURIComponent(branch)}`,
    // Dropping a commit off the branch tip needs a force update; a plain
    // append stays non-forced so a concurrent push still wins.
    amending ? { sha: commit.sha, force: true } : { sha: commit.sha },
  );

  return {
    committed: true,
    commitSha: commit.sha,
    amended: amending,
    expandedMoves,
    expandedDeletes,
    skippedPaths,
  };
}

/** Blobs living under a directory, capped so one dir op can't grow unbounded. */
function blobsUnder(
  blobs: { path: string; mode: string; sha: string }[],
  dirPath: string,
): { path: string; mode: string; sha: string }[] {
  const prefix = `${dirPath}/`;
  const contained = blobs.filter((entry) => entry.path.startsWith(prefix));
  if (contained.length > MAX_DIR_OP_FILES) {
    throw new GithubError(
      422,
      `Folder has too many files (max ${MAX_DIR_OP_FILES}).`,
    );
  }
  return contained;
}

async function postJson<T>(
  token: string,
  path: string,
  body: unknown,
): Promise<T> {
  return sendJson<T>("POST", token, path, body);
}

async function patchJson<T>(
  token: string,
  path: string,
  body: unknown,
): Promise<T> {
  return sendJson<T>("PATCH", token, path, body);
}

async function sendJson<T>(
  method: "POST" | "PATCH",
  token: string,
  path: string,
  body: unknown,
): Promise<T> {
  // Like the write helpers in file.ts, this issues its own `fetch` rather than
  // going through `githubFetch`, so the client's tracing never sees it — and
  // every blob, tree, commit and ref write in the Git Data API path comes
  // through here. A no-op unless AXISNOTE_GH_TRACE=1 (lib/github/trace.ts).
  const started = githubTraceEnabled() ? performance.now() : 0;
  const res = await fetchWhileGitBusy(() => fetch(`${GITHUB_API_URL}${path}`, {
    method,
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: "application/vnd.github+json",
      "X-GitHub-Api-Version": GITHUB_API_VERSION,
      "User-Agent": "axisnote",
      "Content-Type": "application/json",
    },
    body: JSON.stringify(body),
    cache: "no-store",
  }));
  if (githubTraceEnabled()) {
    recordGithubCall({
      method,
      path,
      status: res.status,
      ms: performance.now() - started,
      rateRemaining: res.headers.get("x-ratelimit-remaining"),
      requestId: res.headers.get("x-github-request-id"),
    });
  }
  if (!res.ok) {
    let msg = res.statusText;
    try {
      const data = (await res.json()) as { message?: string };
      msg = data.message ?? msg;
    } catch {
      // ignore
    }
    throw new GithubError(res.status, msg);
  }
  return (await res.json()) as T;
}

function encodePath(path: string): string {
  return path
    .split("/")
    .map((segment) => encodeURIComponent(segment))
    .join("/");
}
