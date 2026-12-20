import type { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

// Who may ask for a page as Markdown: a signed-in user through the usual
// guards, and — for the local workspace — someone signed out, from this site's
// own pages, within a budget per address.

const auth = vi.hoisted(() => vi.fn());
const getSessionJwt = vi.hoisted(() => vi.fn());
const fetchPublicHtml = vi.hoisted(() => vi.fn());

vi.mock("@/auth", () => ({ auth }));
vi.mock("@/lib/auth/token", () => ({ getSessionJwt }));
vi.mock("@/lib/net/fetch-page", () => ({ fetchPublicHtml }));

const { GET } = await import("@/app/api/url-to-markdown/route");

const ARTICLE = `<html><head><title>Post</title></head><body><article><h1>Post</h1>
<p>${"A paragraph long enough to read as an article body. ".repeat(12)}</p></article></body></html>`;

let ip = 0;
function req(site = "same-origin", address = `203.0.113.${++ip}`): NextRequest {
  const url = new URL("https://example.test/api/url-to-markdown?url=https%3A%2F%2Fexample.com%2Fpost");
  return {
    method: "GET",
    headers: new Headers({ "sec-fetch-site": site, "x-forwarded-for": address }),
    nextUrl: url,
    url: url.toString(),
  } as unknown as NextRequest;
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubEnv("UPSTASH_REDIS_REST_URL", "");
  vi.stubEnv("UPSTASH_REDIS_REST_TOKEN", "");
  fetchPublicHtml.mockResolvedValue({ ok: true, url: "https://example.com/post", html: ARTICLE });
});

describe("GET /api/url-to-markdown", () => {
  it("converts for someone signed out, from this site", async () => {
    auth.mockResolvedValue(null);
    const res = await GET(req());
    expect(res.status).toBe(200);
    const body = (await res.json()) as { markdown?: string };
    expect(body.markdown).toContain("A paragraph long enough");
  });

  it("refuses a signed-out request from another site", async () => {
    auth.mockResolvedValue(null);
    const res = await GET(req("cross-site"));
    expect(res.status).toBe(403);
    expect(fetchPublicHtml).not.toHaveBeenCalled();
  });

  it("holds a signed-out address to a small budget", async () => {
    auth.mockResolvedValue(null);
    const statuses: number[] = [];
    for (let i = 0; i < 6; i++) statuses.push((await GET(req("same-origin", "198.51.100.9"))).status);
    expect(statuses.slice(0, 5)).toEqual([200, 200, 200, 200, 200]);
    expect(statuses[5]).toBe(429);
  });

  it("converts for a signed-in user through the usual guards", async () => {
    auth.mockResolvedValue({ user: { name: "x" } });
    getSessionJwt.mockResolvedValue({ accessToken: "gho_token", githubId: 1, githubLogin: "me" });
    const res = await GET(req());
    expect(res.status).toBe(200);
  });

  it("treats a session whose token has gone as signed out", async () => {
    auth.mockResolvedValue({ user: { name: "x" } });
    getSessionJwt.mockResolvedValue(null);
    const res = await GET(req());
    expect(res.status).toBe(200);
  });
});
