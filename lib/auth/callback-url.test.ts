import { describe, expect, it } from "vitest";

import { sanitizeCallbackUrl } from "./callback-url";

describe("sanitizeCallbackUrl", () => {
  it("accepts same-origin absolute paths", () => {
    expect(sanitizeCallbackUrl("/workspace/o/r")).toBe("/workspace/o/r");
    expect(sanitizeCallbackUrl("/workspaces?x=1")).toBe("/workspaces?x=1");
  });

  it("takes the first value from an array", () => {
    expect(sanitizeCallbackUrl(["/a", "/b"])).toBe("/a");
  });

  it("rejects empty / missing values", () => {
    expect(sanitizeCallbackUrl(undefined)).toBeNull();
    expect(sanitizeCallbackUrl(null)).toBeNull();
    expect(sanitizeCallbackUrl("")).toBeNull();
    expect(sanitizeCallbackUrl([])).toBeNull();
  });

  it("rejects open-redirect vectors (off-origin)", () => {
    expect(sanitizeCallbackUrl("https://evil.com")).toBeNull();
    expect(sanitizeCallbackUrl("//evil.com")).toBeNull();
    expect(sanitizeCallbackUrl("/\\evil.com")).toBeNull();
    expect(sanitizeCallbackUrl("javascript:alert(1)")).toBeNull();
    expect(sanitizeCallbackUrl("relative/path")).toBeNull();
    expect(sanitizeCallbackUrl("/\t/evil.com")).toBeNull();
    expect(sanitizeCallbackUrl("/\n/evil.com")).toBeNull();
    expect(sanitizeCallbackUrl("/\r/evil.com")).toBeNull();
  });
});
