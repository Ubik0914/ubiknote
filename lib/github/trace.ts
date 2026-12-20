import "server-only";

import { AsyncLocalStorage } from "node:async_hooks";

/**
 * Tracing for GitHub API traffic, off unless `AXISNOTE_GH_TRACE=1`.
 *
 * Two levels, both written as one-line JSON to stdout so a `vercel logs` tail
 * or a local `npm run dev` can be grepped and counted:
 *
 *   - one line per GitHub call (`gh.call`), from `githubFetch` and from the
 *     three write helpers in `file.ts` that issue their own `fetch`;
 *   - one line per HTTP request (`gh.request`) — how many calls it made, how
 *     long they took in total, and which single call was the slowest.
 *
 * Nothing that identifies content is written. Paths are normalised before
 * logging: owner, repo, branch, blob SHA and file path all become placeholders,
 * and query values are dropped except for the three that describe the *shape*
 * of a request rather than its subject (`recursive`, `per_page`, `page`).
 * Tokens and file bodies are never passed to this module at all.
 */

// `WEBSIDIAN_GH_TRACE` is the name from before the rename, still honoured so
// an existing setup keeps tracing.
const ENABLED =
  process.env.AXISNOTE_GH_TRACE === "1" || process.env.WEBSIDIAN_GH_TRACE === "1";

/** True when tracing is on. Exported so hot paths can skip building anything. */
export function githubTraceEnabled(): boolean {
  return ENABLED;
}

type Scope = {
  id: string;
  label: string;
  calls: number;
  totalMs: number;
  maxMs: number;
  maxPath: string;
};

const store = new AsyncLocalStorage<Scope>();

const SHA_RE = /\b[0-9a-f]{40}\b/g;

/** Query parameters whose *value* describes the request's shape, not its subject. */
const SAFE_QUERY_KEYS = new Set(["recursive", "per_page", "page"]);

/**
 * A GitHub path with everything identifying replaced by a placeholder.
 *
 * Order matters: the repo prefix is matched first so `/repos/a/b/contents/x`
 * cannot have its owner mistaken for anything else, and the catch-all path
 * segments (contents, trees, refs) are collapsed afterwards.
 */
export function normalizeGithubPath(raw: string): string {
  const [pathPart, queryPart] = raw.split("?");
  let p = pathPart;

  p = p.replace(/^\/repos\/[^/]+\/[^/]+/, "/repos/:owner/:repo");
  p = p.replace(/^\/user\/installations\/[^/]+/, "/user/installations/:id");
  // A file path can contain slashes, so it runs to the end of the path.
  p = p.replace(/\/contents\/.*$/, "/contents/:path");
  p = p.replace(/\/git\/(refs?)\/heads\/.*$/, "/git/$1/heads/:branch");
  p = p.replace(/\/git\/trees\/[^/]+$/, "/git/trees/:ref");
  p = p.replace(/\/git\/blobs\/[^/]+$/, "/git/blobs/:sha");
  p = p.replace(/\/git\/commits\/[^/]+$/, "/git/commits/:sha");
  p = p.replace(SHA_RE, ":sha");

  if (!queryPart) return p;
  const kept: string[] = [];
  for (const pair of queryPart.split("&")) {
    const key = pair.split("=")[0];
    if (!key) continue;
    const value = new URLSearchParams(pair).get(key);
    kept.push(SAFE_QUERY_KEYS.has(key) ? `${key}=${value ?? ""}` : key);
  }
  return kept.length > 0 ? `${p}?${kept.join("&")}` : p;
}

/**
 * Records one GitHub call. Called from the client wrapper and from the write
 * helpers that bypass it; a no-op when tracing is off.
 */
export function recordGithubCall(call: {
  method: string;
  /** Raw API path — normalised here, never logged as given. */
  path: string;
  status: number;
  ms: number;
  rateRemaining: string | null;
  requestId: string | null;
}): void {
  if (!ENABLED) return;
  const scope = store.getStore();
  const path = normalizeGithubPath(call.path);
  const ms = Math.round(call.ms);
  if (scope) {
    scope.calls += 1;
    scope.totalMs += ms;
    if (ms > scope.maxMs) {
      scope.maxMs = ms;
      scope.maxPath = path;
    }
  }
  console.log(
    JSON.stringify({
      t: "gh.call",
      rid: scope?.id ?? null,
      method: call.method,
      path,
      status: call.status,
      ms,
      rateRemaining: call.rateRemaining,
      ghRequestId: call.requestId,
    }),
  );
}

/**
 * Runs `fn` as one traced request and prints its summary afterwards.
 *
 * Wrapped at the boundaries that correspond to one HTTP request: the two
 * server components a workspace page renders, the file and batch API routes,
 * and the MCP endpoint. A route without a wrapper still emits its per-call
 * lines — it just has no summary, and `rid` is null on them.
 *
 * `label` names the boundary (e.g. "page:note", "api:file.PUT"). A page is two
 * boundaries because a layout and its page are separate React subtrees inside
 * the same request; summing the two summaries gives the request's total.
 */
export async function withGithubTrace<T>(
  label: string,
  fn: () => Promise<T>,
): Promise<T> {
  if (!ENABLED) return fn();
  const scope: Scope = {
    id: Math.random().toString(36).slice(2, 10),
    label,
    calls: 0,
    totalMs: 0,
    maxMs: 0,
    maxPath: "",
  };
  const started = Date.now();
  try {
    return await store.run(scope, fn);
  } finally {
    console.log(
      JSON.stringify({
        t: "gh.request",
        rid: scope.id,
        label,
        calls: scope.calls,
        ghTotalMs: scope.totalMs,
        maxMs: scope.maxMs,
        maxPath: scope.maxPath || null,
        wallMs: Date.now() - started,
      }),
    );
  }
}
