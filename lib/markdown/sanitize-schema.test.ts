import rehypeKatex from "rehype-katex";
import rehypeRaw from "rehype-raw";
import rehypeSanitize from "rehype-sanitize";
import rehypeStringify from "rehype-stringify";
import remarkGfm from "remark-gfm";
import remarkMath from "remark-math";
import remarkParse from "remark-parse";
import remarkRehype from "remark-rehype";
import { unified } from "unified";
import { describe, expect, it } from "vitest";

import { composeMarkdown } from "@/lib/markdown/registry";

const { sanitizeSchema } = composeMarkdown();

// Mirrors MarkdownView's pipeline (react-markdown uses the same unified stack
// under the hood): raw HTML is materialised, sanitized, THEN KaTeX runs — so
// user markup is filtered while trusted plugin output survives.
async function render(md: string): Promise<string> {
  const file = await unified()
    .use(remarkParse)
    .use(remarkGfm)
    .use(remarkMath)
    .use(remarkRehype, { allowDangerousHtml: true })
    .use(rehypeRaw)
    .use(rehypeSanitize, sanitizeSchema)
    .use(rehypeKatex)
    .use(rehypeStringify)
    .process(md);
  return String(file);
}

describe("sanitizeSchema (stored-XSS defence, issue #221)", () => {
  it("strips <script> embedded in a note", async () => {
    const html = await render('hello\n\n<script>alert("xss")</script>\n');
    expect(html).not.toContain("<script");
    expect(html).not.toContain("alert(");
  });

  it("strips event handlers and javascript: URLs", async () => {
    const html = await render(
      '<img src="x" onerror="alert(1)">\n\n<a href="javascript:alert(1)">x</a>\n',
    );
    expect(html).not.toContain("onerror");
    expect(html).not.toContain("javascript:");
  });

  it("strips iframes and style-based exfiltration", async () => {
    const html = await render(
      '<iframe src="https://evil.example"></iframe>\n\n<div style="background:url(https://evil.example)">x</div>\n',
    );
    expect(html).not.toContain("<iframe");
    expect(html).not.toContain("evil.example");
  });

  it("keeps benign HTML notes rely on (details/summary, sub/sup, br, img)", async () => {
    const html = await render(
      "<details><summary>more</summary>body</details>\n\nH<sub>2</sub>O<br>\n\n<img src=\"https://example.com/a.png\">\n",
    );
    expect(html).toContain("<details>");
    expect(html).toContain("<summary>more</summary>");
    expect(html).toContain("<sub>2</sub>");
    expect(html).toContain('src="https://example.com/a.png"');
  });

  it("keeps GFM task-list checkboxes, including checked state", async () => {
    const html = await render("- [x] done\n- [ ] todo\n");
    expect(html).toContain('type="checkbox"');
    expect(html).toContain("checked");
  });

  it("keeps fenced-code language classes (highlight/mermaid routing)", async () => {
    const html = await render("```mermaid\ngraph TD;\n```\n");
    expect(html).toContain("language-mermaid");
  });

  it("still renders math through KaTeX after sanitization", async () => {
    const html = await render("$E=mc^2$\n");
    expect(html).toContain("katex");
  });

  it("keeps GFM tables", async () => {
    const html = await render("| a | b |\n| - | - |\n| 1 | 2 |\n");
    expect(html).toContain("<table>");
    expect(html).toContain("<td>1</td>");
  });

  // An embedded attachment (lib/markdown/transform.ts) is an image whose title
  // names its kind, and whose URL is relative; both have to survive for the
  // renderer to draw a player or a PDF viewer in its place.
  it("keeps an attachment embed's relative URL and its kind in the title", async () => {
    const html = await render('![talk.mp3](/local/media/.media/talk.mp3 "wsd-media:audio")\n');
    expect(html).toContain('src="/local/media/.media/talk.mp3"');
    expect(html).toContain('title="wsd-media:audio"');
  });
});
