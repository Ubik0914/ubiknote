import { describe, expect, it } from "vitest";
import rehypeStringify from "rehype-stringify";
import remarkBreaks from "remark-breaks";
import remarkGfm from "remark-gfm";
import remarkParse from "remark-parse";
import remarkRehype from "remark-rehype";
import { unified } from "unified";

import rehypeCitations from "@/lib/markdown/rehype-citations";

const render = (md: string) =>
  String(
    unified()
      .use(remarkParse)
      .use(remarkGfm)
      .use(remarkBreaks)
      .use(remarkRehype)
      .use(rehypeCitations)
      .use(rehypeStringify)
      .processSync(md),
  );

const links = (html: string) => [...html.matchAll(/<a href="(#[^"]+)" class="wsd-cite">(\d+)<\/a>/g)].map((m) => `${m[2]}→${m[1]}`);

describe("rehypeCitations", () => {
  it("links a citation to a list item that starts with its number", () => {
    const html = render("- 何をするのも面倒に感じる[1]\n\n## 出典\n\n- [1] 本の名前\n- [2] 別の本\n");
    expect(links(html)).toEqual(["1→#cite-1"]);
    expect(html).toContain('<li id="cite-1">[1] 本の名前</li>');
  });

  it("links to item n of a numbered list under a sources heading", () => {
    const html = render("A[1] and B[2].\n\n## References\n\n1. https://a.example\n2. https://b.example\n");
    expect(links(html)).toEqual(["1→#cite-1", "2→#cite-2"]);
    expect(html).toMatch(/<li id="cite-2">/);
  });

  it("does not take a numbered list outside a sources section", () => {
    const html = render("See [1].\n\n## Steps\n\n1. one\n2. two\n");
    expect(links(html)).toEqual([]);
  });

  it("finds sources written one per line in a paragraph", () => {
    const html = render("Claim[2]\n\n[1] first\n[2] second\n");
    expect(links(html)).toEqual(["2→#cite-2"]);
    expect(html).toContain('<span class="wsd-cite-source" id="cite-2">[2]</span>');
  });

  it("links several numbers in one pair of brackets", () => {
    const html = render("Both[1, 2].\n\n## 参考\n\n1. a\n2. b\n");
    expect(links(html)).toEqual(["1→#cite-1", "2→#cite-2"]);
  });

  it("leaves a number with no source as text", () => {
    const html = render("Only text[3].\n\n## 参考\n\n1. a\n");
    expect(links(html)).toEqual([]);
    expect(html).toContain("Only text[3].");
  });

  it("does not link inside code or links, or a source line to itself", () => {
    const html = render("`x[1]` and [here](https://e.example)[1]\n\n- [1] source\n");
    expect(links(html)).toEqual(["1→#cite-1"]);
    expect(html).toContain("<code>x[1]</code>");
  });

  it("falls back to a GFM footnote with the same number", () => {
    const html = render("Plain[1] and real[^1].\n\n[^1]: The note.\n");
    expect(links(html)).toContain("1→#user-content-fn-1");
  });
});
