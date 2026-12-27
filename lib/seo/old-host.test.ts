import { describe, expect, it } from "vitest";

import nextConfig from "@/next.config";

const OLD = "axisnote.vercel.app";

describe("the old address", () => {
  it("moves pages, and leaves MCP, OAuth and the local workspace where they are", async () => {
    const moved = (await nextConfig.redirects!()).filter((r) =>
      r.has?.some((h) => h.type === "host" && h.value === OLD),
    );
    const sources = moved.map((r) => r.source);
    expect(sources).toContain("/");
    expect(sources).toContain("/workspace/:path*");
    for (const kept of ["/api", "/oauth", "/.well-known", "/local", "/_next"]) {
      expect(sources.filter((s) => s.startsWith(kept))).toEqual([]);
    }
    for (const r of moved) expect(r.destination).toBe(`https://note.ubikgear.com${r.source}`);
  });
});
