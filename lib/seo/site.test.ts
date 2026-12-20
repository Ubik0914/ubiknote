import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { DISALLOWED_PREFIXES, absoluteUrl, siteUrl } from "@/lib/seo/site";

const KEYS = [
  "NEXT_PUBLIC_SITE_URL",
  "AUTH_URL",
  "VERCEL_PROJECT_PRODUCTION_URL",
] as const;

let saved: Record<string, string | undefined>;

beforeEach(() => {
  saved = Object.fromEntries(KEYS.map((k) => [k, process.env[k]]));
  for (const k of KEYS) delete process.env[k];
});

afterEach(() => {
  for (const k of KEYS) {
    if (saved[k] === undefined) delete process.env[k];
    else process.env[k] = saved[k];
  }
});

describe("siteUrl", () => {
  it("prefers an explicitly configured site URL", () => {
    process.env.NEXT_PUBLIC_SITE_URL = "https://axisnote.example";
    process.env.AUTH_URL = "https://auth.example";
    expect(siteUrl()).toBe("https://axisnote.example");
  });

  it("falls back to AUTH_URL, which every deployment already sets", () => {
    process.env.AUTH_URL = "https://auth.example";
    expect(siteUrl()).toBe("https://auth.example");
  });

  it("uses Vercel's production host, not the preview's own", () => {
    // A preview deployment is not the canonical address of anything, so
    // pointing its metadata at production keeps previews out of an index.
    process.env.VERCEL_PROJECT_PRODUCTION_URL = "axisnote-md.vercel.app";
    expect(siteUrl()).toBe("https://axisnote-md.vercel.app");
  });

  it("strips trailing slashes so joins never double up", () => {
    process.env.NEXT_PUBLIC_SITE_URL = "https://axisnote.example///";
    expect(siteUrl()).toBe("https://axisnote.example");
    expect(absoluteUrl("/docs")).toBe("https://axisnote.example/docs");
  });

  it("falls back to localhost with nothing configured", () => {
    expect(siteUrl()).toBe("http://localhost:3000");
  });
});

describe("absoluteUrl", () => {
  beforeEach(() => {
    process.env.NEXT_PUBLIC_SITE_URL = "https://axisnote.example";
  });

  it("joins a leading-slash path", () => {
    expect(absoluteUrl("/docs/faq")).toBe("https://axisnote.example/docs/faq");
  });

  it("adds the slash a path is missing rather than concatenating", () => {
    expect(absoluteUrl("docs/faq")).toBe("https://axisnote.example/docs/faq");
  });
});

describe("DISALLOWED_PREFIXES", () => {
  it("covers every route that renders someone's own notes", () => {
    expect(DISALLOWED_PREFIXES).toContain("/workspace/");
    expect(DISALLOWED_PREFIXES).toContain("/local");
    expect(DISALLOWED_PREFIXES).toContain("/api/");
  });

  it("does not disallow the docs, which are the whole public surface", () => {
    for (const prefix of DISALLOWED_PREFIXES) {
      expect("/docs/faq".startsWith(prefix)).toBe(false);
      expect("/contact".startsWith(prefix)).toBe(false);
    }
  });
});
