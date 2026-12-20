import rehypeParse from "rehype-parse";
import rehypeStringify from "rehype-stringify";
import { unified } from "unified";
import { describe, expect, it } from "vitest";

import { rehypeTableLists } from "@/lib/markdown/rehype-table-lists";

const run = (html: string): string =>
  String(
    unified()
      .use(rehypeParse, { fragment: true })
      .use(rehypeTableLists)
      .use(rehypeStringify)
      .processSync(html),
  );

const cell = (inner: string) => `<table><tbody><tr><td>${inner}</td></tr></tbody></table>`;

describe("rehypeTableLists", () => {
  it("turns a cell of bullet lines into a list", () => {
    expect(run(cell("- one<br>- two"))).toContain(
      '<ul class="wsd-cell-list"><li>one</li><li>two</li></ul>',
    );
  });

  it("turns numbered lines into an ordered list", () => {
    expect(run(cell("1. one<br>2. two"))).toContain(
      '<ol class="wsd-cell-list"><li>one</li><li>two</li></ol>',
    );
  });

  it("does the same for a header cell", () => {
    const html = "<table><thead><tr><th>- a<br>- b</th></tr></thead></table>";
    expect(run(html)).toContain("<ul");
  });

  it("leaves prose alone, even with a dash in it", () => {
    expect(run(cell("intro<br>- one"))).toBe(cell("intro<br>- one"));
    expect(run(cell("a - b"))).toBe(cell("a - b"));
    expect(run(cell("plain"))).toBe(cell("plain"));
  });

  it("keeps the markup inside an item", () => {
    // The commonest cell of all: a list of links. The nodes are moved into the
    // item, never re-serialized, so the link survives.
    const out = run(cell('- <a href="/x">one</a><br>- two'));
    expect(out).toContain('<li><a href="/x">one</a></li>');
    expect(out).toContain("<li>two</li>");
  });

  it("nests an indented item under the one above it", () => {
    const out = run(cell("- top<br>  - under<br>  - also under<br>- second top"));
    expect(out).toContain(
      '<ul class="wsd-cell-list"><li>top<ul class="wsd-cell-list">' +
        "<li>under</li><li>also under</li></ul></li><li>second top</li></ul>",
    );
  });

  it("nests a list of links, which is what a task cell usually is", () => {
    const out = run(
      cell(
        '- <a href="/UWA-787">UWA-787</a><br>  - レビュー対応<br>  - <a href="/1796">1796</a>',
      ),
    );
    expect(out).toContain('<li><a href="/UWA-787">UWA-787</a><ul');
    expect(out).toContain("<li>レビュー対応</li>");
    expect(out).toContain('<li><a href="/1796">1796</a></li>');
  });

  it("comes back out to the nearest level that fits", () => {
    const out = run(cell("- a<br>    - deep<br>  - between<br>- back"));
    // "between" is indented less than "deep" but more than "a": it lands on the
    // closest level rather than being dropped.
    expect(out).toContain("<li>deep</li><li>between</li>");
    expect(out).toContain("<li>back</li>");
  });

  it("leaves the rest of the document untouched", () => {
    const html = "<p>- not a table</p>";
    expect(run(html)).toBe(html);
  });
});
