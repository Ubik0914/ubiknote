/**
 * Where "GitHub" actually is.
 *
 * Three different hosts hide behind that one word, and they were spelled out as
 * literals in five files: the REST API (`lib/github/file.ts`, `batch.ts`,
 * `auth.ts`), the web host that serves OAuth token exchange
 * (`lib/auth/refresh.ts`) and App installation (`app/page.tsx`). There was
 * already a `GITHUB_API` constant in `lib/github/client.ts` — it simply had no
 * force, so three call sites went around it.
 *
 * Collecting them here makes pointing a fork at GitHub Enterprise Server, or at
 * a GitHub-compatible host, a matter of two environment variables rather than a
 * search for every occurrence of a string (#471). An eslint rule keeps new
 * literals from creeping back in.
 *
 * Not `server-only`: `app/page.tsx` builds the installation URL during a server
 * render, but nothing here reads the filesystem or touches a secret — these are
 * public base URLs.
 */

/** Trims a trailing slash so callers can always concatenate an absolute path. */
function normalize(value: string | undefined, fallback: string): string {
  const raw = value?.trim();
  if (!raw) return fallback;
  return raw.replace(/\/+$/, "");
}

/**
 * REST API base, e.g. `https://api.github.com`. On GitHub Enterprise Server
 * this is typically `https://<host>/api/v3`.
 */
export const GITHUB_API_URL = normalize(
  process.env.GITHUB_API_URL,
  "https://api.github.com",
);

/**
 * GraphQL endpoint. On github.com it sits under the REST base; on Enterprise
 * Server the two are siblings (`/api/v3` and `/api/graphql`) rather than nested,
 * which is the one case where appending to the REST base is wrong.
 */
export const GITHUB_GRAPHQL_URL = normalize(
  process.env.GITHUB_GRAPHQL_URL,
  GITHUB_API_URL.endsWith("/api/v3")
    ? `${GITHUB_API_URL.slice(0, -"/v3".length)}/graphql`
    : `${GITHUB_API_URL}/graphql`,
);

/**
 * Web base, e.g. `https://github.com` — OAuth token exchange and the GitHub App
 * installation page, neither of which lives under the API host.
 */
export const GITHUB_WEB_URL = normalize(
  process.env.GITHUB_WEB_URL,
  "https://github.com",
);

/** OAuth token-exchange endpoint used when refreshing an expiring token. */
export const GITHUB_OAUTH_TOKEN_URL = `${GITHUB_WEB_URL}/login/oauth/access_token`;

/** Where a user installs the GitHub App onto their account or org. */
export function githubAppInstallUrl(appSlug: string): string {
  return `${GITHUB_WEB_URL}/apps/${encodeURIComponent(appSlug)}/installations/new`;
}

/**
 * Where a user changes which repositories the App may open. GitHub sends the
 * install page on to the existing installation's settings; without a slug, the
 * account's list of installed Apps is the nearest page there is.
 */
export function githubAppSettingsUrl(appSlug: string | undefined): string {
  return appSlug ? githubAppInstallUrl(appSlug) : `${GITHUB_WEB_URL}/settings/installations`;
}
