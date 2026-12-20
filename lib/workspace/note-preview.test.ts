import { describe, expect, it } from "vitest";

import {
  clip,
  noteBody,
  noteName,
  notePreview,
  toPlainText,
} from "@/lib/workspace/note-preview";

describe("noteBody", () => {
  it("drops a leading frontmatter block", () => {
    expect(noteBody("---\ntitle: A\n---\nbody\n")).toBe("body\n");
  });

  it("leaves a note without frontmatter alone", () => {
    expect(noteBody("body\n---\nnot frontmatter\n")).toBe("body\n---\nnot frontmatter\n");
  });
});

describe("toPlainText", () => {
  it("drops fenced code and its contents", () => {
    expect(toPlainText("before\n\n```js\nconst a = 1;\n```\n\nafter")).toBe(
      "before\nafter",
    );
  });

  it("drops an unterminated fence to the end", () => {
    expect(toPlainText("before\n\n```\nstill code")).toBe("before");
  });

  it("keeps a link's label and drops an image entirely", () => {
    expect(toPlainText("see [the docs](https://x.test) and ![alt](a.png)")).toBe(
      "see the docs and",
    );
  });

  it("shows a wikilink's label, or its target when it has none", () => {
    expect(toPlainText("[[Note A|label]] then [[Note B]]")).toBe("label then Note B");
  });

  it("strips heading, quote, list and task prefixes", () => {
    expect(toPlainText("## Heading\n> quoted\n- item\n1. first\n- [ ] todo")).toBe(
      "Heading\nquoted\nitem\nfirst\ntodo",
    );
  });

  it("strips emphasis and inline code markers but keeps the words", () => {
    expect(toPlainText("**bold** *italic* ~~gone~~ `code`")).toBe(
      "bold italic gone code",
    );
  });

  it("collapses blank lines and trims each line", () => {
    expect(toPlainText("a\n\n\n   b   \n")).toBe("a\nb");
  });
});

describe("clip", () => {
  it("leaves text within the limit alone", () => {
    expect(clip("short", 20)).toBe("short");
  });

  it("cuts on a word boundary when there is one", () => {
    expect(clip("alpha beta gamma delta", 18)).toBe("alpha beta gamma…");
  });

  it("cuts mid-word when the text has no spaces to cut on", () => {
    // Japanese is written without spaces, so there is nothing to back up to.
    expect(clip("あいうえおかきくけこ", 5)).toBe("あいうえお…");
  });
});

describe("noteName", () => {
  it("drops the directory and the extension", () => {
    expect(noteName("Folder/Sub/A Note.md")).toBe("A Note");
    expect(noteName("Plain")).toBe("Plain");
  });
});

describe("notePreview", () => {
  it("prefers the frontmatter title over the first heading", () => {
    const p = notePreview("a/b.md", "---\ntitle: From front\n---\n# From H1\ntext");
    expect(p.title).toBe("From front");
  });

  it("falls back to the first H1, then to the file name", () => {
    expect(notePreview("a/b.md", "# From H1\ntext").title).toBe("From H1");
    expect(notePreview("a/b.md", "just text").title).toBe("b");
  });

  it("does not repeat the H1 at the head of the excerpt", () => {
    const p = notePreview("b.md", "# Title\n\nThe body starts here.");
    expect(p.excerpt).toBe("The body starts here.");
  });

  it("reports the directory, icon, colour and tags", () => {
    const p = notePreview(
      "Area/Deep/Note.md",
      "---\nicon: 📝\ncolor: yellow\ntags: [alpha]\n---\nbody with #beta\n",
    );
    expect(p.dir).toBe("Area/Deep");
    expect(p.icon).toBe("📝");
    expect(p.color).toBe("yellow");
    expect(p.tags).toEqual(["alpha", "beta"]);
  });

  it("has no colour when the note names none", () => {
    expect(notePreview("b.md", "---\ntitle: A\n---\nbody").color).toBeNull();
  });

  it("clips the excerpt to the requested length", () => {
    const p = notePreview("b.md", `# T\n\n${"word ".repeat(100)}`, 20);
    expect(p.excerpt.length).toBeLessThanOrEqual(21);
    expect(p.excerpt.endsWith("…")).toBe(true);
  });

  it("has an empty excerpt for a note that is only a heading", () => {
    expect(notePreview("b.md", "# Only a title\n").excerpt).toBe("");
  });
});
