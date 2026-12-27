import { describe, expect, it } from "vitest";

import { expiredSignInHref, sanitizeCallbackUrl } from "./callback-url";

describe("expiredSignInHref", () => {
  it("ends the session first, and carries the whole return address", () => {
    const back = "/oauth/authorize?client_id=a&state=b%26c";
    const url = new URL(expiredSignInHref(back), "https://x.test");
    expect(url.pathname).toBe("/api/auth/signout-expired");
    expect(sanitizeCallbackUrl(url.searchParams.get("callbackUrl"))).toBe(back);
  });
});
