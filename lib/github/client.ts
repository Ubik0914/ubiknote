import "server-only";

import { fetchWhileGitBusy } from "@/lib/github/git-busy";
import { GITHUB_API_URL } from "@/lib/github/hosts";
import { githubTraceEnabled, recordGithubCall } from "@/lib/github/trace";
export const GITHUB_API_VERSION = "2022-11-28";

/**
 * Error thrown for non-OK GitHub API responses. Carries the HTTP status so
 * callers can distinguish 401 (auth) / 403 (forbidden) / 404 (not found).
 *
 * GitHub reports rate limiting as 403 (legacy) or 429, which is easy to
 * mistake for a genuine permissions problem. `rateLimited` flags that case so
 * callers surface a "try again later" message instead of telling the user
 * their GitHub permissions are insufficient. `retryAfterSeconds` is the
 * suggested wait derived from the `retry-after` / `x-ratelimit-reset` headers.
 */
export class GithubError extends Error {
  constructor(
    public status: number,
    message: string,
    public rateLimited = false,
    public retryAfterSeconds?: number,
  ) {
    super(message);
    this.name = "GithubError";
  }
}

/**
 * Detects a rate-limit response and extracts the suggested retry delay.
 * GitHub uses 403/429 with `x-ratelimit-remaining: 0` for primary limits and a
 * `retry-after` header (plus a "secondary rate limit" message) for secondary
 * limits.
 */
function parseRateLimit(
  res: Response,
  message: string,
): { rateLimited: boolean; retryAfterSeconds?: number } {
  if (res.status !== 403 && res.status !== 429) return { rateLimited: false };

  const remaining = res.headers.get("x-ratelimit-remaining");
  const retryAfter = res.headers.get("retry-after");
  const isSecondary = /secondary rate limit/i.test(message);
  const isPrimary = remaining === "0";

  if (!retryAfter && !isSecondary && !isPrimary) return { rateLimited: false };

  let retryAfterSeconds: number | undefined;
  if (retryAfter && /^\d+$/.test(retryAfter.trim())) {
    retryAfterSeconds = Number(retryAfter.trim());
  } else {
    const reset = res.headers.get("x-ratelimit-reset");
    if (reset && /^\d+$/.test(reset.trim())) {
      retryAfterSeconds = Math.max(
        1,
        Math.ceil(Number(reset.trim()) - Date.now() / 1000),
      );
    }
  }

  return { rateLimited: true, retryAfterSeconds };
}

type FetchOptions = {
  /** HTTP method. Defaults to GET. */
  method?: "GET" | "POST" | "PATCH" | "PUT" | "DELETE";
  /** JSON request body; serialized and sent with a JSON Content-Type. */
  body?: unknown;
  /** Accept header override (e.g. raw content). Defaults to GitHub JSON. */
  accept?: string;
  /** Disable Next.js caching for user-specific data. */
  cache?: RequestCache;
};

/**
 * Low-level authenticated GitHub REST request. Server-only.
 * `path` is appended to the API base; query strings should already be encoded.
 */
export async function githubFetch(
  token: string,
  path: string,
  options: FetchOptions = {},
): Promise<Response> {
  const headers: Record<string, string> = {
    Authorization: `Bearer ${token}`,
    Accept: options.accept ?? "application/vnd.github+json",
    "X-GitHub-Api-Version": GITHUB_API_VERSION,
    "User-Agent": "axisnote",
  };
  if (options.body !== undefined) {
    headers["Content-Type"] = "application/json";
  }

  const method = options.method ?? "GET";
  const started = githubTraceEnabled() ? performance.now() : 0;
  const res = await fetchWhileGitBusy(() =>
    fetch(`${GITHUB_API_URL}${path}`, {
      method,
      headers,
      body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
      // GitHub data is per-user; never cache across users at the framework level.
      cache: options.cache ?? "no-store",
    }),
  );
  // Observation only — see lib/github/trace.ts. Off unless AXISNOTE_GH_TRACE=1,
  // and the path is normalised there before anything is written.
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
    const message = await safeErrorMessage(res);
    const { rateLimited, retryAfterSeconds } = parseRateLimit(res, message);
    throw new GithubError(res.status, message, rateLimited, retryAfterSeconds);
  }

  return res;
}

/** Convenience wrapper that parses a JSON response body. */
export async function githubJson<T>(
  token: string,
  path: string,
  options?: FetchOptions,
): Promise<T> {
  const res = await githubFetch(token, path, options);
  return (await res.json()) as T;
}

async function safeErrorMessage(res: Response): Promise<string> {
  try {
    const body = (await res.json()) as { message?: string };
    return body.message ?? res.statusText;
  } catch {
    return res.statusText;
  }
}
