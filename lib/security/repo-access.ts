import "server-only";

import { createHash } from "node:crypto";

import { GithubError, githubJson } from "@/lib/github/client";
import { getFileContent } from "@/lib/github/file";
import { getRepo } from "@/lib/github/tree";
import type { GithubRepo } from "@/lib/github/types";
import { parseSettings } from "@/lib/axisnote/config";
import { configPathCandidates } from "@/lib/workspace/config-dir";

/**
 * Server-side repository allowlist (VAULT-003) and default-branch write guard
 * (VAULT-004).
 *
 * The allowlist is the set of repositories the user granted to the GitHub App
 * installation (see auth.ts: tokens MUST come from a GitHub App). GitHub
 * already refuses API calls outside the installation for App user tokens, but
 * we verify on our side as well so that:
 *   - a misconfigured deployment (classic OAuth App with broad `repo` scope)
 *     fails closed instead of silently exposing every private repo;
 *   - the check compares GitHub repository *ids*, giving rename/transfer
 *     resistance per the VAULT-003 spec.
 */

const META_TTL_MS = 60_000;
const ALLOWLIST_TTL_MS = 5 * 60_000;
const MAX_INSTALLATION_PAGES = 10;
/** How many installation-repository pages to have in flight at once. */
const INSTALLATION_CONCURRENCY = 4;

// Best-effort, process-local caches. On a multi-instance serverless deployment
// each warm instance keeps its own copy, so `invalidateAllowedRepoIds` only
// clears the calling instance — it does not fan out. That is acceptable here:
// GitHub's App-installation access control is the real backstop (a stale
// positive cache can never grant access GitHub itself refuses), and
// `checkRepoAccess` re-reads on a miss so a newly-granted repo isn't stuck
// behind a stale allowlist. Move these to a shared store (Upstash / Vercel KV)
// only if a hard cross-instance guarantee is needed. See issue #169.
const metaCache = new Map<string, { expires: number; meta: GithubRepo }>();
const allowlistCache = new Map<string, { expires: number; ids: Set<number> }>();

// Cache keys are derived from a hash so raw tokens never sit in memory longer
// than necessary in an additional structure.
function tokenKey(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

async function getRepoCached(
  token: string,
  owner: string,
  repo: string,
): Promise<GithubRepo> {
  const key = `${tokenKey(token)}:${owner.toLowerCase()}/${repo.toLowerCase()}`;
  const hit = metaCache.get(key);
  if (hit && hit.expires > Date.now()) return hit.meta;

  const meta = await getRepo(token, owner, repo);
  metaCache.set(key, { expires: Date.now() + META_TTL_MS, meta });
  if (metaCache.size > 5_000) pruneExpired(metaCache);
  return meta;
}

type Installation = { id: number };
type InstallationRepos = { total_count: number; repositories: { id: number }[] };

/**
 * Resolves the set of repository ids accessible through the user's GitHub App
 * installations — the effective allowlist the user opted into at install time.
 *
 * Exported so the repository list can say which repos are actually openable.
 * `/user/repos` answers "what can this person see on GitHub", which is a much
 * larger set: everything they own, collaborate on, or reach through an org.
 * Opening one that isn't in here is a 403, so a list that doesn't distinguish
 * them is a list of traps.
 */
export async function getAllowedRepoIds(token: string): Promise<Set<number>> {
  const key = tokenKey(token);
  const hit = allowlistCache.get(key);
  if (hit && hit.expires > Date.now()) return hit.ids;

  const { installations } = await githubJson<{ installations: Installation[] }>(
    token,
    "/user/installations?per_page=100",
  );

  // Read every installation's repository list, a few requests at a time.
  // This used to be a loop inside a loop, strictly one request after another:
  // someone with two installations of a hundred repos each waited six round
  // trips before the page they asked for could even start loading.
  //
  // The first page of each installation has to come back before the rest can
  // be asked for, because only it carries `total_count` — so the reads happen
  // in two passes, each bounded to INSTALLATION_CONCURRENCY in flight. The set
  // that comes out is the same set, built from the same requests, in a
  // different order.
  const ids = new Set<number>();
  const firsts = await inBatches(installations, (installation) =>
    readInstallationPage(token, installation.id, 1),
  );

  const rest: { id: number; page: number }[] = [];
  for (const [i, first] of firsts.entries()) {
    for (const r of first.repositories) ids.add(r.id);
    const pages = Math.min(
      MAX_INSTALLATION_PAGES,
      Math.ceil(first.total_count / 100),
    );
    for (let page = 2; page <= pages; page++) {
      rest.push({ id: installations[i].id, page });
    }
  }

  for (const data of await inBatches(rest, ({ id, page }) =>
    readInstallationPage(token, id, page),
  )) {
    for (const r of data.repositories) ids.add(r.id);
  }

  allowlistCache.set(key, { expires: Date.now() + ALLOWLIST_TTL_MS, ids });
  if (allowlistCache.size > 5_000) pruneExpired(allowlistCache);
  return ids;
}

function readInstallationPage(
  token: string,
  id: number,
  page: number,
): Promise<InstallationRepos> {
  return githubJson<InstallationRepos>(
    token,
    `/user/installations/${id}/repositories?per_page=100&page=${page}`,
  );
}

/**
 * Maps `items` through `fn`, at most INSTALLATION_CONCURRENCY at a time,
 * preserving order. Same chunked shape as the blob reads in the search-index
 * route; a rejection in any item rejects the whole thing, as a serial loop's
 * first failure did.
 */
async function inBatches<T, R>(
  items: T[],
  fn: (item: T) => Promise<R>,
): Promise<R[]> {
  const out: R[] = [];
  for (let i = 0; i < items.length; i += INSTALLATION_CONCURRENCY) {
    out.push(...(await Promise.all(items.slice(i, i + INSTALLATION_CONCURRENCY).map(fn))));
  }
  return out;
}

/**
 * Drops the cached installation allowlist for a token. Call this after the user
 * changes which repos the installation can see (e.g. creating a repo and
 * attaching it to the installation) so the next access re-reads the updated set
 * instead of waiting out the cache TTL and showing a spurious 403.
 */
export function invalidateAllowedRepoIds(token: string): void {
  allowlistCache.delete(tokenKey(token));
}

function pruneExpired(cache: Map<string, { expires: number }>): void {
  const now = Date.now();
  for (const [k, v] of cache) {
    if (v.expires <= now) cache.delete(k);
  }
}

export type RepoAccess =
  | { ok: true; meta: GithubRepo }
  | { ok: false; error: Response };

/** Access level for a repo the current user can open. */
export type AccessMode = "readwrite" | "readonly";

export type ResolvedAccess =
  | { ok: true; meta: GithubRepo; mode: AccessMode; installed: boolean }
  | { ok: false; error: Response };

function notConnectedResponse(): Response {
  return Response.json(
    { error: "Repository not connected. Install the GitHub App on this repository." },
    { status: 403 },
  );
}

function readOnlyResponse(): Response {
  return Response.json(
    { error: "You have read-only access to this repository." },
    { status: 403 },
  );
}

// Is `repoId` in the user's installation allowlist? Re-reads once on a miss so
// newly-granted access (not yet in the 5-min cache) is picked up on reload
// instead of after a stale-cache delay. "error" means the installation list
// itself couldn't be read — callers fail closed.
async function checkAllowlist(
  token: string,
  repoId: number,
  { rereadOnMiss }: { rereadOnMiss: boolean },
): Promise<"allowed" | "denied" | "error"> {
  let allowed: Set<number>;
  try {
    allowed = await getAllowedRepoIds(token);
  } catch (error) {
    if (error instanceof GithubError) return "error";
    throw error;
  }
  if (allowed.has(repoId)) return "allowed";
  if (!rereadOnMiss) return "denied";
  invalidateAllowedRepoIds(token);
  try {
    allowed = await getAllowedRepoIds(token);
  } catch (error) {
    if (error instanceof GithubError) return "error";
    throw error;
  }
  return allowed.has(repoId) ? "allowed" : "denied";
}

// Reads the workspace's committed opt-in flag (.websidian/settings.json →
// publicReadonly). Best-effort: a missing/unparseable file means "not opted in".
async function isPublicReadonlyEnabled(
  token: string,
  owner: string,
  repo: string,
  ref: string,
): Promise<boolean> {
  for (const path of configPathCandidates("settings.json")) {
    try {
      const text = await getFileContent(token, owner, repo, path, ref);
      return parseSettings(text).publicReadonly === true;
    } catch {
      // Not here; try where the directory used to be called.
    }
  }
  return false;
}

function pushMode(meta: GithubRepo): AccessMode {
  return meta.permissions?.push === false ? "readonly" : "readwrite";
}

/**
 * Resolves the current user's access level for a repo (VAULT-003 allowlist,
 * plus the public read-only opt-in).
 *
 * - In the installation allowlist → read-write, or read-only when GitHub says
 *   the person may not push. GitHub refuses their commits either way, but
 *   publishing and live editing never reach GitHub, so this is their only check.
 * - Public repo that opted in via `.websidian` (publicReadonly) → read-only,
 *   even without the App installed. Public content is world-readable, so this
 *   exposes nothing new; write routes must still reject a read-only mode.
 * - Otherwise → not connected (403).
 *
 * Visibility is read live from GitHub each call, so making a shared repo
 * private immediately drops the read-only path. GitHub metadata errors (404
 * for inaccessible/private repos, etc.) propagate as GithubError for the
 * route's normal error mapping.
 */
export async function resolveRepoAccess(
  token: string,
  owner: string,
  repo: string,
): Promise<ResolvedAccess> {
  const meta = await getRepoCached(token, owner, repo);

  // Escape hatch for local development against a classic OAuth App, where
  // /user/installations is not available. Never set this in production.
  if (process.env.DISABLE_REPO_ALLOWLIST === "true") {
    return { ok: true, meta, mode: pushMode(meta), installed: true };
  }

  // Public repos never need the expensive allowlist re-read on a miss: a
  // non-installed public viewer would always miss, so read the flag instead.
  const firstPass = await checkAllowlist(token, meta.id, {
    rereadOnMiss: meta.private,
  });
  if (firstPass === "error") return { ok: false, error: notConnectedResponse() };
  if (firstPass === "allowed") {
    return { ok: true, meta, mode: pushMode(meta), installed: true };
  }

  if (!meta.private) {
    const enabled = await isPublicReadonlyEnabled(
      token,
      owner,
      repo,
      meta.default_branch,
    );
    if (enabled) return { ok: true, meta, mode: "readonly", installed: false };
  }
  return { ok: false, error: notConnectedResponse() };
}

/**
 * Strict read-write allowlist check (VAULT-003): verifies the target repo is
 * inside the user's installation allowlist and returns its metadata. Unlike
 * {@link resolveRepoAccess} this never grants the public read-only path, so
 * write routes that call it fail closed for read-only viewers. GitHub errors
 * (404 for inaccessible repos, etc.) propagate as GithubError.
 */
export async function checkRepoAccess(
  token: string,
  owner: string,
  repo: string,
): Promise<RepoAccess> {
  const access = await resolveRepoAccess(token, owner, repo);
  if (!access.ok) return access;
  if (access.mode !== "readwrite") {
    return { ok: false, error: access.installed ? readOnlyResponse() : notConnectedResponse() };
  }
  return { ok: true, meta: access.meta };
}

/**
 * Whether the repo is in the user's installation, whatever they may do in it.
 * For the MCP server, which people who can only read a repo also use to read
 * notes. Its writes are all commits, and GitHub refuses those on its own.
 */
export async function checkRepoConnected(
  token: string,
  owner: string,
  repo: string,
): Promise<RepoAccess> {
  const access = await resolveRepoAccess(token, owner, repo);
  if (!access.ok) return access;
  if (!access.installed) return { ok: false, error: notConnectedResponse() };
  return { ok: true, meta: access.meta };
}

/**
 * Default-branch write guard (VAULT-004).
 *
 * Policy decision: writes through this app are restricted to Markdown notes
 * (`.md` only, protected paths rejected), so committing straight to the
 * default branch is acceptable and is the default UX — a workspace is a notes
 * repo, not a codebase. Deployments that still want a PR-based flow can set
 * BLOCK_DEFAULT_BRANCH_WRITES=true to reject default-branch writes with 403.
 */
export function checkBranchWritable(
  meta: GithubRepo,
  branch: string,
): Response | null {
  if (process.env.BLOCK_DEFAULT_BRANCH_WRITES !== "true") return null;
  if (branch === meta.default_branch) {
    return Response.json(
      {
        error:
          `Direct push to the default branch (${meta.default_branch}) is not allowed ` +
          "on this deployment. Use a dedicated edits branch.",
      },
      { status: 403 },
    );
  }
  return null;
}
