import { describe, expect, it } from "vitest";

import { extractArticle } from "@/lib/markdown/article-extract";
import { articleMarkdown } from "@/lib/markdown/article";

const PAGE = "https://example.com/blog/post";

// A page shaped like a real one: chrome above and below, a sidebar of links
// beside, and the article in the middle.
const FULL_PAGE = `
<!doctype html>
<html>
  <head>
    <title>Cooking rice | Example Blog</title>
    <meta property="og:title" content="Cooking rice">
    <script>window.analytics = 1;</script>
  </head>
  <body>
    <header class="site-header"><a href="/">Example Blog</a></header>
    <nav><a href="/a">A</a><a href="/b">B</a><a href="/c">C</a></nav>
    <div class="wrapper">
      <article class="post-content">
        <h1>Cooking rice</h1>
        <p>Rinse the rice until the water runs clear, then let it rest for
        thirty minutes so the grains take up water evenly before any heat
        touches them.</p>
        <h2>Ratios</h2>
        <ul><li>One cup rice</li><li>One and a fifth cups water</li></ul>
        <p>See the <a href="/notes/water">note on water</a> and this
        <a href="https://other.example/ratio">table of ratios</a>.</p>
        <img src="/img/pot.png" alt="A pot">
        <blockquote>Heat is the last ingredient.</blockquote>
        <pre><code>rice --rinse</code></pre>
      </article>
      <aside class="related">
        <a href="/1">Related one</a><a href="/2">Related two</a><a href="/3">Related three</a>
      </aside>
    </div>
    <footer>© Example</footer>
  </body>
</html>`;

describe("extractArticle", () => {
  const article = extractArticle(FULL_PAGE, PAGE);

  it("takes the title from the page's own metadata", () => {
    expect(article.title).toBe("Cooking rice");
  });

  it("keeps the article's prose, headings, lists, quotes and code", () => {
    expect(article.markdown).toContain("Rinse the rice");
    expect(article.markdown).toContain("## Ratios");
    expect(article.markdown).toContain("- One cup rice");
    expect(article.markdown).toContain("> Heat is the last ingredient.");
    expect(article.markdown).toContain("rice --rinse");
  });

  it("leaves the furniture behind", () => {
    // Nav, header, footer, the sidebar of related links, and the script.
    expect(article.markdown).not.toContain("Related one");
    expect(article.markdown).not.toContain("© Example");
    expect(article.markdown).not.toContain("window.analytics");
    expect(article.markdown).not.toContain("Example Blog");
  });

  it("rewrites relative links and images against the page they came from", () => {
    expect(article.markdown).toContain("https://example.com/notes/water");
    expect(article.markdown).toContain("https://example.com/img/pot.png");
    // An already-absolute link elsewhere is left alone.
    expect(article.markdown).toContain("https://other.example/ratio");
  });

  it("drops the article's own <h1> when it just repeats the title", () => {
    // The importer prints the title itself, so the page's copy would be twice.
    expect(article.markdown.startsWith("# Cooking rice")).toBe(false);
  });
});

describe("extractArticle: narrowing", () => {
  it("finds the prose when the page has no <article> or <main>", () => {
    const html = `<html><body>
      <div id="nav"><a href="/x">X</a><a href="/y">Y</a></div>
      <div id="container"><div class="entry">
        <p>${"The body of the piece, which is long enough to be the obvious answer. ".repeat(6)}</p>
      </div></div>
    </body></html>`;
    const { markdown } = extractArticle(html, PAGE);
    expect(markdown).toContain("The body of the piece");
    expect(markdown).not.toContain("(https://example.com/x)");
  });

  it("prefers sentences over a longer column of links", () => {
    // Link text is discounted, so the shorter prose column wins.
    const links = Array.from(
      { length: 40 },
      (_, i) => `<a href="/p/${i}">A headline about something ${i}</a>`,
    ).join("");
    const html = `<html><body><div class="page">
      <div class="list">${links}</div>
      <div class="story"><p>${"Sentences that actually say something. ".repeat(10)}</p></div>
    </div></body></html>`;
    const { markdown } = extractArticle(html, PAGE);
    expect(markdown).toContain("Sentences that actually say something.");
    expect(markdown).not.toContain("A headline about something 3");
  });

  it("keeps the words of a link it cannot resolve", () => {
    const html = `<html><body><article><p>Press <a href="javascript:go()">here</a> now, and
      read ${"a decent amount of surrounding prose so this is the article. ".repeat(4)}</p></article></body></html>`;
    const { markdown } = extractArticle(html, PAGE);
    expect(markdown).toContain("Press here now");
    expect(markdown).not.toContain("javascript:");
  });

  it("brings back text, never markup", () => {
    // What lands in the note is Markdown the renderer will sanitise anyway,
    // but a clipped page should not be carrying tags around in the first place.
    const html = `<html><body><article>
      <p>${"Real sentences that make this the article body. ".repeat(4)}</p>
      <script>alert(1)</script>
      <iframe src="https://evil.example/x"></iframe>
      <object data="x.swf"></object>
      <p onclick="steal()">Ordinary text.</p>
      <my-widget data-x="1">Widget words.</my-widget>
    </article></body></html>`;
    const { markdown } = extractArticle(html, PAGE);
    expect(markdown).toContain("Ordinary text.");
    expect(markdown).not.toMatch(/<[a-z!/]/i);
    expect(markdown).not.toContain("alert(1)");
    expect(markdown).not.toContain("evil.example");
    expect(markdown).not.toContain("onclick");
  });

  it("returns an empty body rather than throwing on junk", () => {
    expect(extractArticle("", PAGE).markdown).toBe("");
    expect(extractArticle("<p>unclosed", PAGE).markdown).toContain("unclosed");
  });
});

describe("articleMarkdown", () => {
  it("prints the title, the source, then the article", () => {
    expect(
      articleMarkdown({ title: "A page", url: PAGE, markdown: "Body text." }),
    ).toBe(`## A page\n\n> 出典: <${PAGE}>\n\nBody text.`);
  });

  it("still records the source when the page had no title", () => {
    const out = articleMarkdown({ title: null, url: PAGE, markdown: "Body." });
    expect(out).toBe(`> 出典: <${PAGE}>\n\nBody.`);
  });
});
