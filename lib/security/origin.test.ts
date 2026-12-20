import { describe, expect, it } from "vitest";

import {
  isAllowedNavigationRequest,
  isSameOriginRequest,
} from "@/lib/security/origin";

function req(headers: Record<string, string>): Request {
  return new Request("https://app.example/api/auth/signout-expired", {
    headers,
  });
}

describe("isSameOriginRequest", () => {
  it("accepts same-origin and direct (none) fetches", () => {
    expect(isSameOriginRequest(req({ "sec-fetch-site": "same-origin" }))).toBe(true);
    expect(isSameOriginRequest(req({ "sec-fetch-site": "none" }))).toBe(true);
  });

  it("rejects cross-site and same-site fetches", () => {
    expect(isSameOriginRequest(req({ "sec-fetch-site": "cross-site" }))).toBe(false);
    expect(isSameOriginRequest(req({ "sec-fetch-site": "same-site" }))).toBe(false);
  });

  it("falls back to Origin vs Host when Sec-Fetch-Site is absent", () => {
    expect(
      isSameOriginRequest(
        req({ origin: "https://app.example", host: "app.example" }),
      ),
    ).toBe(true);
    expect(
      isSameOriginRequest(
        req({ origin: "https://evil.example", host: "app.example" }),
      ),
    ).toBe(false);
  });
});

describe("isAllowedNavigationRequest (drive-by sign-out, issue #224)", () => {
  it("rejects a cross-site subresource load (the <img> vector)", () => {
    expect(
      isAllowedNavigationRequest(
        req({ "sec-fetch-site": "cross-site", "sec-fetch-dest": "image" }),
      ),
    ).toBe(false);
    expect(
      isAllowedNavigationRequest(
        req({ "sec-fetch-site": "cross-site", "sec-fetch-dest": "empty" }),
      ),
    ).toBe(false);
    expect(
      isAllowedNavigationRequest(
        req({ "sec-fetch-site": "cross-site", "sec-fetch-dest": "iframe" }),
      ),
    ).toBe(false);
  });

  it("allows the legitimate flows", () => {
    // Same-origin redirect from /login.
    expect(
      isAllowedNavigationRequest(
        req({ "sec-fetch-site": "same-origin", "sec-fetch-dest": "document" }),
      ),
    ).toBe(true);
    // Entry that started cross-site (external link → expired session chain).
    expect(
      isAllowedNavigationRequest(
        req({ "sec-fetch-site": "cross-site", "sec-fetch-dest": "document" }),
      ),
    ).toBe(true);
    // Address-bar navigation.
    expect(
      isAllowedNavigationRequest(
        req({ "sec-fetch-site": "none", "sec-fetch-dest": "document" }),
      ),
    ).toBe(true);
  });
});
