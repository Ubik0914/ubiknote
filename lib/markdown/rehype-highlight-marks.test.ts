import remarkGfm from "remark-gfm";
import remarkParse from "remark-parse";
import remarkRehype from "remark-rehype";
import rehypeStringify from "rehype-stringify";
import { unified } from "unified";
import { describe, expect, it } from "vitest";

import { rehypeHighlightMarks } from "@/lib/markdown/rehype-highlight-marks";

const run = (md: string) =>
  String(
    unified().use(remarkParse).use(remarkGfm).use(remarkRehype).use(rehypeHighlightMarks).use(rehypeStringify).processSync(md),
  );

describe("rehypeHighlightMarks", () => {
  it("marks ==text==", () => {
    expect(run("a ==big== deal")).toBe("<p>a <mark>big</mark> deal</p>");
  });

  it("marks several on one line, and a single character", () => {
    expect(run("==a== and ==b c==")).toBe("<p><mark>a</mark> and <mark>b c</mark></p>");
  });

  it("wraps markup inside the highlight", () => {
    expect(run("==see **this** now==")).toBe("<p><mark>see <strong>this</strong> now</mark></p>");
    expect(run("==**bold**==")).toBe("<p><mark><strong>bold</strong></mark></p>");
  });

  it("needs no space just inside the markers", () => {
    expect(run("a == b == c")).toBe("<p>a == b == c</p>");
    expect(run("x ==y == z")).toBe("<p>x ==y == z</p>");
  });

  it("leaves code, ===, and an unclosed marker alone", () => {
    expect(run("`==no==`")).toBe("<p><code>==no==</code></p>");
    expect(run("a === b")).toBe("<p>a === b</p>");
    expect(run("==open only")).toBe("<p>==open only</p>");
  });

  it("works in list items and headings", () => {
    expect(run("- ==x==")).toContain("<li><mark>x</mark></li>");
    expect(run("# ==H==")).toBe("<h1><mark>H</mark></h1>");
  });
});
