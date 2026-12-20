import { describe, expect, it } from "vitest";

import { htmlToMarkdown } from "@/lib/markdown/html-to-md";

// The flattener's job is only visible at the end of the pipeline it serves, so
// it is tested through that: HTML in, Markdown out, and the table has to
// survive as a table.

const TABLE = (cell: string) =>
  `<table><thead><tr><th>a</th><th>b</th></tr></thead><tbody><tr><td>x</td><td>${cell}</td></tr></tbody></table>`;

const rows = (md: string) => md.split("\n").filter((l) => l.startsWith("|")).length;

describe("a table cell holding blocks", () => {
  it("keeps a bulleted cell on one row", () => {
    const md = htmlToMarkdown(TABLE("<ul><li>one</li><li>two</li></ul>"));
    // Header, delimiter, one body row — and nothing spilled out below.
    expect(rows(md)).toBe(3);
    expect(md).toContain("- one<br>- two");
    expect(md.split("\n")).toHaveLength(3);
  });

  it("numbers an ordered list", () => {
    const md = htmlToMarkdown(TABLE("<ol><li>one</li><li>two</li></ol>"));
    expect(md).toContain("1. one<br>2. two");
    expect(rows(md)).toBe(3);
  });

  it("keeps inline markup inside a bullet", () => {
    const md = htmlToMarkdown(
      TABLE('<ul><li><a href="https://e.com">one</a></li><li><strong>two</strong></li></ul>'),
    );
    expect(md).toContain("[one](https://e.com)");
    expect(md).toContain("*two*");
    expect(rows(md)).toBe(3);
  });

  it("puts paragraphs on their own lines", () => {
    const md = htmlToMarkdown(TABLE("<p>first</p><p>second</p>"));
    expect(md).toContain("first<br>second");
    expect(rows(md)).toBe(3);
  });

  it("indents a nested list instead of flattening it", () => {
    // The indent cannot travel as text — hast-util-to-mdast applies HTML
    // whitespace rules and drops it — so it rides along in the raw <br>.
    const md = htmlToMarkdown(
      TABLE("<ul><li>one<ul><li>deeper</li></ul></li><li>two</li></ul>"),
    );
    expect(md).toContain("- one<br>  - deeper<br>- two");
    expect(rows(md)).toBe(3);
  });

  it("keeps a nested list of links intact — the task-cell shape", () => {
    const md = htmlToMarkdown(
      TABLE(
        '<ul><li><a href="/UWA-787">UWA-787</a><ul><li>レビュー対応</li>' +
          '<li><a href="/1796">1796</a></li></ul></li></ul>',
      ),
    );
    expect(md).toContain(
      "- [UWA-787](/UWA-787)<br>  - レビュー対応<br>  - [1796](/1796)",
    );
    expect(rows(md)).toBe(3);
  });

  it("leaves an ordinary cell exactly as it was", () => {
    const md = htmlToMarkdown(TABLE("just text"));
    expect(md).toContain("| x | just text |");
  });

  it("leaves lists outside tables alone", () => {
    const md = htmlToMarkdown("<ul><li>one</li><li>two</li></ul>");
    expect(md).toBe("- one\n- two");
  });
});
