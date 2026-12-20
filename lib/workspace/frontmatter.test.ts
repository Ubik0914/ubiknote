import matter from "gray-matter";
import { describe, expect, it } from "vitest";

// Regression for issue #223: gray-matter pinned js-yaml <3.15.0, whose merge-
// key handling is quadratic in the number of repeated aliases
// (GHSA-h67p-54hq-rp68) — a crafted note frontmatter could burn server CPU on
// every render. With the patched js-yaml this parses in milliseconds.
describe("frontmatter parsing (js-yaml DoS, issue #223)", () => {
  it("parses a merge-key alias bomb without quadratic blowup", () => {
    const aliases = new Array(10_000).fill("*a").join(", ");
    const doc = `---\na: &a {x: 1}\nb:\n  <<: [${aliases}]\n---\nbody\n`;
    const startedAt = Date.now();
    const parsed = matter(doc);
    expect(Date.now() - startedAt).toBeLessThan(2000);
    expect(parsed.content.trim()).toBe("body");
  });

  it("still parses ordinary frontmatter", () => {
    const parsed = matter("---\ntitle: hello\ntags: [a, b]\n---\ntext\n");
    expect(parsed.data).toEqual({ title: "hello", tags: ["a", "b"] });
    expect(parsed.content.trim()).toBe("text");
  });
});
