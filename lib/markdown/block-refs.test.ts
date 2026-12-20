import remarkGfm from "remark-gfm";
import remarkParse from "remark-parse";
import remarkRehype from "remark-rehype";
import rehypeStringify from "rehype-stringify";
import { unified } from "unified";
import { describe, expect, it } from "vitest";

import { blockOf, newBlockId, rehypeBlockRefs } from "@/lib/markdown/block-refs";
import { transformWikiSyntax } from "@/lib/markdown/transform";

const html = (md: string) =>
  String(unified().use(remarkParse).use(remarkGfm).use(remarkRehype).use(rehypeBlockRefs).use(rehypeStringify).processSync(md));

describe("rehypeBlockRefs", () => {
  it("takes the marker off a paragraph and makes it the id", () => {
    expect(html("Some text here ^abc12")).toBe('<p id="^abc12" class="wsd-block-ref">Some text here</p>');
  });

  it("works on list items, before a nested list", () => {
    const out = html("- one ^a1\n  - inner\n- two");
    expect(out).toContain('<li id="^a1" class="wsd-block-ref">one');
    expect(out).toContain("<li>inner</li>");
  });

  it("leaves a caret that is not at the end, or not after a space, alone", () => {
    expect(html("x^2 is a square")).toBe("<p>x^2 is a square</p>");
    expect(html("2^10")).toBe("<p>2^10</p>");
  });
});

describe("blockOf", () => {
  const note = "# T\n\nFirst para line one\nline two ^p1\n\n- item a ^i1\n  - child\n- item b\n\nlast";

  it("returns the whole paragraph without the marker", () => {
    expect(blockOf(note, "p1")).toBe("First para line one\nline two");
  });

  it("returns a list item with what is indented under it", () => {
    expect(blockOf(note, "i1")).toBe("- item a\n  - child");
  });

  it("is null for an id nobody has", () => {
    expect(blockOf(note, "zzz")).toBeNull();
  });
});

describe("newBlockId", () => {
  it("does not reuse an id already in the note", () => {
    const id = newBlockId("a ^xyz\n");
    expect(id).toMatch(/^[a-z0-9]+$/);
    expect(id).not.toBe("xyz");
  });
});

describe("links to blocks", () => {
  const ctx = { owner: "o", repo: "r", ref: "main", allPaths: ["Note.md"] };
  it("keeps ^id as written in the address", () => {
    expect(transformWikiSyntax("[[Note#^abc]]", ctx)).toBe("[Note > ^abc](/workspace/note/o/r/Note.md#%5Eabc)");
  });
});
