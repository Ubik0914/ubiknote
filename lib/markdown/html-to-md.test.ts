import { describe, expect, it } from "vitest";

import { htmlToMarkdown } from "@/lib/markdown/html-to-md";

describe("htmlToMarkdown", () => {
  it("converts headings and inline emphasis", () => {
    expect(htmlToMarkdown("<h2>Title</h2>")).toBe("## Title");
    expect(htmlToMarkdown("<p>a <strong>b</strong> <em>c</em></p>")).toBe("a **b** _c_");
  });

  it("converts links", () => {
    expect(htmlToMarkdown('<a href="https://x.com">x</a>')).toBe("[x](https://x.com)");
  });

  it("converts bullet and numbered lists", () => {
    expect(htmlToMarkdown("<ul><li>a</li><li>b</li></ul>")).toBe("- a\n- b");
    expect(htmlToMarkdown("<ol><li>a</li><li>b</li></ol>")).toBe("1. a\n2. b");
  });

  it("converts a GFM table", () => {
    const html =
      "<table><thead><tr><th>a</th><th>b</th></tr></thead>" +
      "<tbody><tr><td>1</td><td>2</td></tr></tbody></table>";
    expect(htmlToMarkdown(html)).toBe(
      ["| a | b |", "| - | - |", "| 1 | 2 |"].join("\n"),
    );
  });

  it("converts inline and block code", () => {
    expect(htmlToMarkdown("<p><code>x</code></p>")).toBe("`x`");
    expect(htmlToMarkdown("<pre><code>a\nb</code></pre>")).toContain("```");
  });

  it("returns empty string for empty/plain input", () => {
    expect(htmlToMarkdown("")).toBe("");
    expect(htmlToMarkdown("   ")).toBe("");
  });
});
