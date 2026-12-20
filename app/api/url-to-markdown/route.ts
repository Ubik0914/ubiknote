import type { NextRequest } from "next/server";

import { auth } from "@/auth";
import { extractArticle } from "@/lib/markdown/article-extract";
import { fetchPublicHtml } from "@/lib/net/fetch-page";
import { requestClientInfo } from "@/lib/security/audit";
import { crossOriginResponse, isSameOriginRequest } from "@/lib/security/origin";
import { enforceRateLimit, rateLimitResponse } from "@/lib/security/rate-limit";
import { withWorkspaceRoute } from "@/lib/security/route";
import { BRAND } from "@/lib/branding";

// Reads a page and gives back its article as Markdown, for "paste a URL →
// 取り込む" in the editor.
//
// Same fence as the link preview next door: signed in with a usable GitHub
// token and rate limited per user — or, signed out (the local workspace), held
// to this site's own pages and a smaller budget per address — and the fetch
// itself done by
// lib/net/fetch-page.ts, which is where the SSRF reasoning lives. Two
// differences, both because an article is bigger than a `<head>`: a larger byte
// cap, and a longer timeout, since this is a deliberate action someone is
// waiting on rather than a card filling itself in.
//
// The reply is text. Nothing fetched is ever handed back as markup — the
// Markdown goes into the note, and the note is rendered through the same
// sanitising pipeline as everything else.

const RATE_LIMIT = 10;
const RATE_WINDOW_MS = 60_000;
// Signed out — the local workspace, which needs no account — the budget is
// per address and smaller, and only this site's own pages may ask: an open
// page-to-Markdown service is a fetcher anyone could point anywhere.
const ANON_LIMIT = 5;
const ANON_WINDOW_MS = 60_000;
const ANON_HOURLY_LIMIT = 40;
const MAX_BYTES = 1_500 * 1024;
const TIMEOUT_MS = 12_000;

async function convert(searchParams: URLSearchParams): Promise<Response> {
  const requested = searchParams.get("url");
  if (!requested) {
    return Response.json({ error: "url is required" }, { status: 400 });
  }

  const page = await fetchPublicHtml(requested, {
    userAgent: `${BRAND.userAgent}-import`,
    maxBytes: MAX_BYTES,
    timeoutMs: TIMEOUT_MS,
  });
  if (!page.ok) {
    if (page.reason === "unsupported-url") {
      return Response.json({ error: "Unsupported URL" }, { status: 400 });
    }
    if (page.reason === "not-html") {
      return Response.json({ error: "Not an HTML page" }, { status: 415 });
    }
    return Response.json({ error: "Could not load page" }, { status: 502 });
  }

  const article = extractArticle(page.html, page.url);
  if (!article.markdown) {
    return Response.json({ error: "No readable article" }, { status: 422 });
  }
  return Response.json({ url: page.url, ...article });
}

// Signed in, a usable GitHub token and the per-user budget are the wrapper's
// (lib/security/route.ts, #470). No repository is involved.
const signedIn = withWorkspaceRoute(
  {
    access: "none",
    rateLimit: { prefix: "url-to-markdown", limit: RATE_LIMIT, windowMs: RATE_WINDOW_MS },
  },
  ({ searchParams }) => convert(searchParams),
);

export async function GET(request: NextRequest): Promise<Response> {
  // A session goes through the wrapper. One whose GitHub token has gone is
  // answered 401 there, and is then treated like no session at all: importing
  // into the local workspace needs no GitHub access.
  if (await auth()) {
    const response = await signedIn(request);
    if (response.status !== 401) return response;
  }

  if (!isSameOriginRequest(request)) return crossOriginResponse();
  const { ip } = requestClientInfo(request);
  const key = ip ?? "unknown";
  const minute = await enforceRateLimit(`url-to-markdown-anon:${key}`, ANON_LIMIT, ANON_WINDOW_MS);
  if (!minute.ok) return rateLimitResponse(minute.retryAfterSeconds);
  const hour = await enforceRateLimit(`url-to-markdown-anon-h:${key}`, ANON_HOURLY_LIMIT, 60 * 60_000);
  if (!hour.ok) return rateLimitResponse(hour.retryAfterSeconds);
  return convert(request.nextUrl.searchParams);
}
