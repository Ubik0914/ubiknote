import { describe, expect, it } from "vitest";

import { docHeadings } from "@/lib/docs/toc";

describe("docHeadings", () => {
  it("collects h2 and h3, skipping h1 and deeper levels", () => {
    const md = "# Title\n\n## One\ntext\n\n### One-a\n\n#### too deep\n\n## Two";
    expect(docHeadings(md)).toEqual([
      { depth: 2, text: "One", slug: "one" },
      { depth: 3, text: "One-a", slug: "one-a" },
      { depth: 2, text: "Two", slug: "two" },
    ]);
  });

  it("ignores headings inside fenced code blocks", () => {
    const md = "## Real\n\n```\n## not a heading\n```\n\n## Also real";
    expect(docHeadings(md).map((h) => h.text)).toEqual(["Real", "Also real"]);
  });

  it("slugs match the rendered heading ids", () => {
    expect(docHeadings("## Hello World!")).toEqual([
      { depth: 2, text: "Hello World!", slug: "hello-world" },
    ]);
  });

  it("returns empty for a body with no h2/h3", () => {
    expect(docHeadings("# Only a title\n\nbody text")).toEqual([]);
  });
});
