// The one place that decides what this deployment's public address is, for
// everything a crawler or a link preview reads: `metadataBase`, canonical
// URLs, the sitemap, robots.txt, and the absolute URLs inside JSON-LD.
//
// Deliberately synchronous and header-free, unlike `publicOrigin()` in
// lib/oauth/metadata.ts. That one answers "which origin is this particular
// request arriving on", which is the right question for OAuth — a token has
// to come back to the host that issued it. This one answers "what is the
// address of this site", which has exactly one answer whatever host a given
// request used, and must be answerable at module scope (Next reads
// `metadataBase` while evaluating the layout) and without making robots.txt
// and the sitemap dynamic routes.

import { BRAND } from "@/lib/branding";

/** Origin with no trailing slash, e.g. `https://axisnote-md.vercel.app`. */
export function siteUrl(): string {
  const configured =
    process.env.NEXT_PUBLIC_SITE_URL ?? process.env.AUTH_URL ?? "";
  if (configured) return configured.replace(/\/+$/, "");
  // Vercel names the production deployment even in preview builds, which is
  // what we want: a preview's own URL is not the canonical address of
  // anything, and pointing previews at production keeps preview deploys from
  // competing with the real site in an index.
  const vercel = process.env.VERCEL_PROJECT_PRODUCTION_URL;
  if (vercel) return `https://${vercel.replace(/\/+$/, "")}`;
  return "http://localhost:3000";
}

/** Absolute URL for a site-relative path. */
export function absoluteUrl(path: string): string {
  return `${siteUrl()}${path.startsWith("/") ? path : `/${path}`}`;
}

/** The product's name, as it appears in titles, OG tags and JSON-LD. */
export const SITE_NAME = BRAND.name;

/**
 * Where this project's own source lives. Not built from `GITHUB_WEB_URL`
 * on purpose: that setting points the *app* at the GitHub a deployment signs
 * into (possibly GitHub Enterprise); the source is on github.com whichever
 * GitHub a deployment talks to.
 */
// eslint-disable-next-line no-restricted-syntax
export const SOURCE_URL = "https://github.com/Ubik0914/ubiknote";

export const SITE_DESCRIPTION = BRAND.description;

/**
 * Routes no crawler should index, as robots.txt `Disallow` prefixes.
 *
 * Two different reasons, and both matter:
 *  - `/workspace`, `/local`, `/api` — someone else's notes, or an endpoint.
 *    They are behind auth or behind the browser, so a crawler gets nothing
 *    useful, but the URLs themselves can leak repository and note names
 *    through a referrer or a shared link.
 *  - `/login`, `/offline`, `/oauth` — real pages with nothing to read. They
 *    dilute the index and compete with the docs for the same queries.
 *
 * The pages themselves also carry `robots: { index: false }` (see
 * `noIndex` below). robots.txt asks a crawler not to *fetch*; the meta tag
 * tells one that fetched anyway not to *index*. A URL that is only
 * disallowed can still appear in results on the strength of inbound links.
 */
export const DISALLOWED_PREFIXES = [
  "/api/",
  "/local",
  "/import",
  "/login",
  "/oauth/",
  "/offline",
  "/workspace/",
] as const;

/**
 * `robots` metadata for a page that must not be indexed. `nocache` and the
 * Google-specific pair keep an already-crawled copy from lingering as a
 * snippet or a cached page.
 */
export const noIndex = {
  index: false,
  follow: false,
  nocache: true,
  googleBot: { index: false, follow: false },
} as const;
