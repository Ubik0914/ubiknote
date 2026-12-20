import { githubJson } from "@/lib/github/client";
import { githubErrorResponse } from "@/lib/github/errors";
import { readManyBlobs } from "@/lib/github/bulk-read";
import { getTree } from "@/lib/github/tree";
import { enforceRateLimit, rateLimitResponse } from "@/lib/security/rate-limit";
import { withWorkspaceRoute } from "@/lib/security/route";

// Read-only content index for workspace-wide search, in two halves.
//
// `GET` answers with the workspace's Markdown tree — every note's path and blob
// SHA, and nothing else. It is one git-tree call.
//
// `POST { shas }` answers with the content of those blobs and only those.
//
// The split is what makes the index cheap to keep current. A blob is immutable
// and named by its own hash, so a note whose SHA the client already holds
// cannot have changed: it asks what the workspace looks like now (one request),
// then asks for the handful of blobs that are new to it. Building the whole
// index used to be one git-tree call plus one blob call per note — four hundred
// and one requests for a four-hundred-note workspace, spent again on every page
// load because the index lived only in React state. A refresh is now typically
// one request, and two when you have edited something.
//
// Both fan a single request out into GitHub calls, so — like recent-files —
// they are amplification-sensitive (VAULT-007): cap the work and budget it per
// user.
// How many notes the index may cover.
//
// It used to be 800, which a real vault walks past — the one this was measured
// against has 847 notes, so its board and its workspace search were quietly
// missing fifty of them with nothing on screen to say which. The cap is not
// about steady-state cost: the index is incremental, and a client that already
// has it spends one tree call per visit however large the workspace. It bounds
// the *first* build, and that build now reads fifty blobs per request through
// GraphQL instead of one per call, so the same budget reaches far further.
const MAX_FILES = 5000;
const MAX_FILE_BYTES = 256 * 1024;
const BLOB_CONCURRENCY = 8;

const RATE_LIMIT = 10;
// The manifest is a single tree call, and a client with a warm cache asks for
// it on every visit — so it is budgeted separately and far more generously
// than a full build.
const MANIFEST_RATE_LIMIT = 60;
const RATE_WINDOW_MS = 60_000;

export type SearchIndexManifestEntry = { path: string; sha: string };

/**
 * How many blobs one POST may ask for. Smaller than the index's own cap on
 * purpose: a first build of a large vault is several of these rather than one
 * request that holds a connection open for a minute, and the client walks them
 * (see fetchBlobs in lib/workspace/search-index.ts).
 */
const MAX_REQUESTED_BLOBS = 500;
type GithubBlob = { content: string; encoding: string };

// Search targets Markdown notes: `.md` and `.markdown`.
function isSearchable(path: string): boolean {
  const lower = path.toLowerCase();
  return lower.endsWith(".md") || lower.endsWith(".markdown");
}

/** The Markdown blobs of `ref`, capped, plus whether anything was left out. */
async function markdownTree(
  token: string,
  owner: string,
  repo: string,
  ref: string,
): Promise<{ entries: SearchIndexManifestEntry[]; truncated: boolean }> {
  const tree = await getTree(token, owner, repo, ref);
  const blobs = tree.tree.filter(
    (e) =>
      e.type === "blob" &&
      isSearchable(e.path) &&
      (e.size === undefined || e.size <= MAX_FILE_BYTES),
  );
  return {
    entries: blobs.slice(0, MAX_FILES).map((e) => ({ path: e.path, sha: e.sha })),
    // `truncated` if GitHub truncated the tree itself, or we hit the file cap.
    truncated: tree.truncated || blobs.length > MAX_FILES,
  };
}

/** Read one blob as text. Returns null rather than failing the whole batch. */
async function readBlob(
  token: string,
  owner: string,
  repo: string,
  sha: string,
): Promise<string | null> {
  try {
    const blob = await githubJson<GithubBlob>(
      token,
      `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/git/blobs/${sha}`,
    );
    return blob.encoding === "base64"
      ? Buffer.from(blob.content, "base64").toString("utf-8")
      : blob.content;
  } catch {
    return null;
  }
}

/**
 * Read many blobs: in batches through GraphQL, which answers for fifty at a
 * time, and one at a time for whatever that cannot serve — a token without
 * GraphQL, an Enterprise Server too old for it, a blob it declines to hand
 * over whole.
 */
async function readBlobs(
  token: string,
  owner: string,
  repo: string,
  shas: string[],
): Promise<{ blobs: { sha: string; content: string }[]; missed: boolean }> {
  const out: { sha: string; content: string }[] = [];
  let missed = false;
  let remaining = shas;
  try {
    const bulk = await readManyBlobs(token, owner, repo, shas);
    for (const [sha, content] of bulk) out.push({ sha, content });
    remaining = shas.filter((sha) => !bulk.has(sha));
  } catch {
    // Fall through to the per-blob path with everything still to read.
  }
  for (let i = 0; i < remaining.length; i += BLOB_CONCURRENCY) {
    const slice = remaining.slice(i, i + BLOB_CONCURRENCY);
    const read = await Promise.all(
      slice.map(async (sha) => ({ sha, content: await readBlob(token, owner, repo, sha) })),
    );
    for (const r of read) {
      if (r.content === null) missed = true;
      else out.push({ sha: r.sha, content: r.content });
    }
  }
  return { blobs: out, missed };
}

/**
 * The workspace's Markdown tree: what notes exist and which blob each one is.
 *
 * One git-tree call, no content. This is what a client with a stored index
 * asks for on every visit, which is why it is budgeted generously — the answer
 * is usually "nothing has changed" and costs nobody anything.
 *
 * Session, token and repo access are the wrapper's (lib/security/route.ts,
 * #470). The budget stays here, after the access check, keyed per mode.
 */
export const GET = withWorkspaceRoute(
  { access: "read", target: "query" },
  async ({ jwt, token, owner, repo, branch, meta }) => {
    const ref = branch || meta!.default_branch;
    try {
      const limiterKey = `search-index:${jwt.githubId ?? jwt.githubLogin ?? "unknown"}`;
      const limit = await enforceRateLimit(
        `${limiterKey}:manifest`,
        MANIFEST_RATE_LIMIT,
        RATE_WINDOW_MS,
      );
      if (!limit.ok) return rateLimitResponse(limit.retryAfterSeconds);

      const { entries, truncated } = await markdownTree(token, owner, repo, ref);
      return Response.json({ ref, entries, truncated });
    } catch (error) {
      return githubErrorResponse(error);
    }
  },
);

type BlobsBody = { owner?: string; repo?: string; ref?: string; shas?: unknown };

/**
 * The content of specific blobs — the other half of an incremental refresh.
 *
 * A POST rather than a GET because the SHA list is unbounded, and because this
 * reads nothing the caller has not already been told about by the manifest.
 * It is still a read: nothing here writes.
 *
 * Same origin, session, token and repo access are the wrapper's.
 */
export const POST = withWorkspaceRoute<BlobsBody>(
  { access: "read", target: "body" },
  async ({ jwt, token, body, owner, repo }) => {
    if (!Array.isArray(body.shas)) {
      return Response.json({ error: "shas must be an array" }, { status: 400 });
    }
    // Only well-formed hashes reach GitHub, and only as many as a full build
    // would have cost anyway.
    const shas = [
      ...new Set(
        body.shas.filter((s): s is string => typeof s === "string" && /^[0-9a-f]{40}$/i.test(s)),
      ),
    ];
    if (shas.length > MAX_REQUESTED_BLOBS) {
      return Response.json({ error: "Too many blobs requested" }, { status: 413 });
    }

    try {
      const limiterKey = `search-index:${jwt.githubId ?? jwt.githubLogin ?? "unknown"}`;
      const limit = await enforceRateLimit(limiterKey, RATE_LIMIT, RATE_WINDOW_MS);
      if (!limit.ok) return rateLimitResponse(limit.retryAfterSeconds);

      const { blobs, missed } = await readBlobs(token, owner, repo, shas);
      return Response.json({ blobs, truncated: missed });
    } catch (error) {
      return githubErrorResponse(error);
    }
  },
);
