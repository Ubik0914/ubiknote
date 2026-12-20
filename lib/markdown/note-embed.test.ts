import remarkBreaks from "remark-breaks";
import remarkGfm from "remark-gfm";
import remarkParse from "remark-parse";
import remarkRehype from "remark-rehype";
import rehypeStringify from "rehype-stringify";
import { unified } from "unified";
import { describe, expect, it } from "vitest";

import { NOTE_EMBED_TITLE, parseEmbedHref, rehypeNoteEmbeds, sectionOf } from "@/lib/markdown/note-embed";
import { transformWikiSyntax } from "@/lib/markdown/transform";

const ctx = { owner: "o", repo: "r", ref: "main", allPaths: ["Notes/Plan.md", "img.png", "Other.md"] };

const html = (md: string) =>
  String(
    unified()
      .use(remarkParse)
      .use(remarkGfm)
      .use(remarkBreaks)
      .use(remarkRehype)
      .use(rehypeNoteEmbeds)
      .use(rehypeStringify)
      .processSync(transformWikiSyntax(md, ctx)),
  );

describe("transformWikiSyntax: note embeds", () => {
  it("marks an embedded note, keeping attachments as they were", () => {
    const out = transformWikiSyntax("![[Plan]]\n![[img.png]]", ctx);
    const [note, image] = out.split("\n");
    expect(note).toContain(`"${NOTE_EMBED_TITLE}"`);
    expect(note).toContain("/workspace/note/o/r/Notes/Plan.md");
    expect(image).not.toContain(NOTE_EMBED_TITLE);
  });

  it("carries the section, and labels it the way Obsidian does", () => {
    const out = transformWikiSyntax("![[Plan#Step 2]]", ctx);
    expect(out).toContain("Plan.md#Step%202");
    expect(out).toContain("![Plan > Step 2]");
  });

  it("leaves an embed of a missing note as its text", () => {
    expect(transformWikiSyntax("![[Nowhere]]", ctx)).toBe("Nowhere");
  });

  it("keeps the line count, so read-view lines still match the note", () => {
    const md = "a\n![[Plan]]\nb";
    expect(transformWikiSyntax(md, ctx).split("\n")).toHaveLength(3);
  });
});

describe("rehypeNoteEmbeds", () => {
  it("lifts an embed on its own line out of the paragraph", () => {
    const out = html("Before\n![[Plan]]\nAfter");
    expect(out).toMatch(/<p>Before<\/p>\s*<div class="wsd-note-embed-host"><img[^>]*title="wsd-note-embed"[^>]*><\/div>\s*<p>After<\/p>/);
  });

  it("lifts a paragraph that is only the embed", () => {
    expect(html("![[Plan]]")).toMatch(/^<div class="wsd-note-embed-host"><img/);
  });

  it("turns an embed inside a sentence into a link", () => {
    const out = html("See ![[Plan]] for details");
    expect(out).toContain('<a href="/workspace/note/o/r/Notes/Plan.md">Plan</a>');
    expect(out).not.toContain("wsd-note-embed-host");
  });

  it("keeps the lines around the embed with their breaks", () => {
    const out = html("one\ntwo\n![[Plan]]\nthree");
    expect(out).toMatch(/<p>one<br>\s*two<\/p>/);
    expect(out).toContain("<p>three</p>");
  });
});

describe("sectionOf", () => {
  const note = "# Title\nintro\n## Step 1\na\n### Detail\nb\n## Step 2: Set up\nc\n```\n## not a heading\n```\n# Next\nd";

  it("takes the heading and everything under it, to the next heading at its level", () => {
    expect(sectionOf(note, "Step 1")).toBe("## Step 1\na\n### Detail\nb");
  });

  it("matches by slug, and skips headings inside code fences", () => {
    expect(sectionOf(note, "step 2: set up")).toBe("## Step 2: Set up\nc\n```\n## not a heading\n```");
  });

  it("runs to the end when nothing follows", () => {
    expect(sectionOf(note, "Next")).toBe("# Next\nd");
  });

  it("is null for a heading that is not there", () => {
    expect(sectionOf(note, "Missing")).toBeNull();
  });
});

describe("parseEmbedHref", () => {
  it("splits the address and decodes the section", () => {
    expect(parseEmbedHref("/workspace/note/o/r/a.md#Step%202")).toEqual({
      pathname: "/workspace/note/o/r/a.md",
      section: "Step 2",
    });
  });
});
