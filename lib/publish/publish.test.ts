import { describe, expect, it } from "vitest";

import {
  EMPTY_CONFIG,
  applyRule,
  assetRefs,
  coveredPaths,
  isCovered,
  pageDescription,
  pathFromSegments,
  publicHref,
  publicMarkdown,
} from "@/lib/publish/publish";

const cfg = applyRule(applyRule(EMPTY_CONFIG, "folder", "Blog", true), "note", "About.md", true);

describe("rules", () => {
  it("covers single notes and whole folders, never dot-folders or other files", () => {
    expect(isCovered(cfg, "About.md")).toBe(true);
    expect(isCovered(cfg, "Blog/2026/Post.md")).toBe(true);
    expect(isCovered(cfg, "Blogger/Post.md")).toBe(false);
    expect(isCovered(cfg, "Blog/.drafts/x.md")).toBe(false);
    expect(isCovered(cfg, "Blog/pic.png")).toBe(false);
    expect(isCovered(cfg, "Private.md")).toBe(false);
    expect(coveredPaths(cfg, ["Private.md", "Blog/b.md", "About.md", "Blog/a.md"])).toEqual(["About.md", "Blog/a.md", "Blog/b.md"]);
  });
  it("turns rules off", () => {
    expect(applyRule(cfg, "folder", "Blog", false).folders).toEqual([]);
    expect(applyRule(cfg, "note", "About.md", true).notes).toEqual(["About.md"]);
  });
});

describe("addresses", () => {
  it("round-trips a path through the public address", () => {
    const href = publicHref("me", "notes", "Blog/My post.md");
    expect(href).toBe("/p/me/notes/Blog/My%20post");
    const segments = href.split("/").slice(4);
    expect(pathFromSegments(segments)).toBe("Blog/My post.md");
  });
});

describe("assetRefs", () => {
  const all = ["Blog/Post.md", "attachments/a.png", "Blog/img/b.jpg", "doc.pdf"];
  it("finds wiki and Markdown images that are in the repository", () => {
    const md = "![[a.png]]\n![b](img/b.jpg)\n![x](https://x.test/c.png)\n![[doc.pdf]]\n```\n![[a.png]]\n```";
    expect(assetRefs("Blog/Post.md", md, all)).toEqual(["Blog/img/b.jpg", "attachments/a.png"]);
  });
});

describe("publicMarkdown", () => {
  const ctx = {
    owner: "me",
    repo: "notes",
    path: "Blog/Post.md",
    pages: ["Blog/Post.md", "About.md"],
    assets: ["attachments/a.png"],
  };
  it("links published notes and leaves the rest as text", () => {
    const out = publicMarkdown("See [[About]] and [[Private]] and [[About#Me|me]].", ctx);
    expect(out).toBe("See [About](/p/me/notes/About) and Private and [me](/p/me/notes/About#me).");
  });
  it("turns note embeds into links, and drops embeds of unpublished notes", () => {
    expect(publicMarkdown("![[About]]\n![[Private]]", ctx)).toBe("[About](/p/me/notes/About)\n");
  });
  it("points images at their copies, or drops them to alt text", () => {
    const out = publicMarkdown("![[a.png]]\n![alt](../secret.png)\n![w](https://x.test/c.png)", ctx);
    expect(out).toContain("/api/publish/asset?owner=me&repo=notes&path=attachments%2Fa.png");
    expect(out).toContain("\nalt\n");
    expect(out).toContain("![w](https://x.test/c.png)");
    expect(out).not.toContain("/api/github/");
  });
  it("strips the frontmatter", () => {
    expect(publicMarkdown("---\nsecret: 1\n---\nBody", ctx)).toBe("Body");
  });
});

describe("pageDescription", () => {
  it("is plain text", () => {
    expect(pageDescription("---\na: 1\n---\n# Title\nHello **[[World|there]]** [x](y).")).toBe("Hello there x.");
  });
});
