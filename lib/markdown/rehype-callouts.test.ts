import remarkBreaks from "remark-breaks";
import remarkGfm from "remark-gfm";
import remarkParse from "remark-parse";
import remarkRehype from "remark-rehype";
import rehypeStringify from "rehype-stringify";
import { unified } from "unified";
import { describe, expect, it } from "vitest";

import { calloutKind, rehypeCallouts } from "@/lib/markdown/rehype-callouts";

const run = (md: string, breaks = true): string => {
  const p = unified().use(remarkParse).use(remarkGfm);
  if (breaks) p.use(remarkBreaks);
  return String(p.use(remarkRehype).use(rehypeCallouts).use(rehypeStringify).processSync(md));
};

describe("rehypeCallouts", () => {
  it("draws a callout with its title and body", () => {
    const html = run("> [!warning] Before you deploy\n> Run the migrations first.");
    expect(html).toContain('<div class="callout" data-callout="warning">');
    expect(html).toContain('<div class="callout-title"><svg');
    expect(html).toContain('<span class="callout-title-text">Before you deploy</span>');
    expect(html).toContain('<div class="callout-content"><p>Run the migrations first.</p>');
    expect(html).not.toContain("[!warning]");
    expect(html).not.toContain("<blockquote");
  });

  it("names an untitled callout after its type", () => {
    expect(run("> [!tip]\n> Use ⌘K.")).toContain('<span class="callout-title-text">Tip</span>');
  });

  it("keeps a title-only callout without an empty body", () => {
    const html = run("> [!info] Just a heading");
    expect(html).toContain("Just a heading");
    expect(html).not.toContain("callout-content");
  });

  it("maps Obsidian's aliases, and draws unknown types as notes", () => {
    expect(calloutKind("TLDR")).toBe("abstract");
    expect(calloutKind("caution")).toBe("warning");
    expect(calloutKind("error")).toBe("danger");
    expect(calloutKind("whatever")).toBe("note");
    const html = run("> [!whatever]\n> text");
    expect(html).toContain('data-callout="note"');
    expect(html).toContain('<span class="callout-title-text">Whatever</span>');
  });

  it("folds with - and opens with +", () => {
    const closed = run("> [!faq]- Why?\n> Because.");
    expect(closed).toContain('<details class="callout" data-callout="question">');
    expect(closed).toContain('<summary class="callout-title">');
    expect(closed).not.toContain("open");
    expect(run("> [!faq]+ Why?\n> Because.")).toContain('<details class="callout" data-callout="question" open>');
  });

  it("keeps inline markup in the title and further paragraphs in the body", () => {
    const html = run("> [!note] See **this** [link](https://x.test)\n> First.\n>\n> Second.");
    expect(html).toContain('<span class="callout-title-text">See <strong>this</strong> <a href="https://x.test">link</a></span>');
    expect(html).toContain("<p>First.</p>");
    expect(html).toContain("<p>Second.</p>");
  });

  it("nests", () => {
    const html = run("> [!note] Outer\n> > [!warning] Inner\n> > body");
    expect(html.match(/class="callout"/g)?.length).toBe(2);
    expect(html).toContain('data-callout="warning"');
  });

  it("works without remark-breaks", () => {
    const html = run("> [!note] Title\n> body", false);
    expect(html).toContain('<span class="callout-title-text">Title</span>');
    expect(html).toContain("<p>body</p>");
  });

  it("leaves ordinary quotes alone", () => {
    expect(run("> just a quote")).toBe("<blockquote>\n<p>just a quote</p>\n</blockquote>");
    expect(run("> see [!note] later")).toContain("<blockquote>");
  });
});
