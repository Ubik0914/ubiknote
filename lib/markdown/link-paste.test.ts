import { describe, expect, it } from "vitest";

import { isEmbeddable } from "@/lib/markdown/link-embed";
import {
  isHttpUrl,
  isImageUrl,
  linkPasteChoices,
  linkSelectionChoices,
  mentionLabel,
} from "@/lib/markdown/link-paste";

describe("isHttpUrl", () => {
  it("accepts a whole http(s) URL", () => {
    expect(isHttpUrl("https://example.com/a?b=1#c")).toBe(true);
    expect(isHttpUrl("http://example.com")).toBe(true);
    expect(isHttpUrl("  https://example.com  ")).toBe(true);
  });

  it("rejects prose that merely contains a link", () => {
    expect(isHttpUrl("see https://example.com")).toBe(false);
    expect(isHttpUrl("https://a.com https://b.com")).toBe(false);
    expect(isHttpUrl("https://example.com\nmore")).toBe(false);
  });

  it("rejects schemes that are not http(s)", () => {
    // The paste menu must never turn these into a link.
    expect(isHttpUrl("javascript:alert(1)")).toBe(false);
    expect(isHttpUrl("data:text/html,<script>")).toBe(false);
    expect(isHttpUrl("file:///etc/passwd")).toBe(false);
    expect(isHttpUrl("mailto:a@b.com")).toBe(false);
  });

  it("rejects plain text", () => {
    expect(isHttpUrl("")).toBe(false);
    expect(isHttpUrl("example.com")).toBe(false);
  });
});

describe("isImageUrl", () => {
  it("matches image extensions, ignoring query and fragment", () => {
    expect(isImageUrl("https://e.com/a.png")).toBe(true);
    expect(isImageUrl("https://e.com/a.JPG?w=100")).toBe(true);
    expect(isImageUrl("https://e.com/a.svg#x")).toBe(true);
  });

  it("does not match a page that merely mentions one", () => {
    expect(isImageUrl("https://e.com/page?img=a.png")).toBe(false);
    expect(isImageUrl("https://e.com/a.html")).toBe(false);
  });
});

describe("mentionLabel", () => {
  it("uses the host without www.", () => {
    expect(mentionLabel("https://www.example.com/very/long/path")).toBe(
      "example.com",
    );
    expect(mentionLabel("https://docs.example.co.jp/x")).toBe(
      "docs.example.co.jp",
    );
  });
});

describe("linkPasteChoices", () => {
  const kinds = (url: string, sel = "") =>
    linkPasteChoices(url, sel).map((c) => c.kind);

  it("always offers URL, bookmark and mention", () => {
    expect(kinds("https://example.com/page")).toEqual([
      "url",
      "bookmark",
      "mention",
      "import",
    ]);
  });

  it("offers to import the article of a page, but not of an image or a video", () => {
    // There is no article inside a .png or a YouTube watch page, so the round
    // trip is not offered where it could only come back empty.
    expect(kinds("https://example.com/page")).toContain("import");
    expect(kinds("https://e.com/a.png")).not.toContain("import");
    expect(kinds("https://youtu.be/dQw4w9WgXcQ")).not.toContain("import");
  });

  it("adds an image embed for image URLs", () => {
    const choices = linkPasteChoices("https://e.com/a.png");
    expect(choices.map((c) => c.kind)).toEqual([
      "url",
      "embed",
      "bookmark",
      "mention",
    ]);
    expect(choices.find((c) => c.kind === "embed")!.markdown).toBe(
      "![](https://e.com/a.png)",
    );
  });

  it("adds a player embed for an allowlisted provider", () => {
    const embed = linkPasteChoices("https://youtu.be/dQw4w9WgXcQ").find(
      (c) => c.kind === "embed",
    )!;
    // The note stores the original URL; the player URL is derived at render.
    expect(embed.markdown).toBe("```embed\nhttps://youtu.be/dQw4w9WgXcQ\n```");
  });

  it("offers an embed for a post, and no article import", () => {
    const kindsFor = kinds("https://x.com/jack/status/20");
    expect(kindsFor).toContain("embed");
    // There is no article inside a single post, same as a video page.
    expect(kindsFor).not.toContain("import");
    const embed = linkPasteChoices("https://x.com/jack/status/20").find(
      (c) => c.kind === "embed",
    )!;
    expect(embed.markdown).toBe("```embed\nhttps://x.com/jack/status/20\n```");
  });

  it("offers no embed when there is nothing to embed", () => {
    expect(kinds("https://example.com/article")).not.toContain("embed");
  });

  it("writes a bookmark as a fence holding just the URL", () => {
    const bookmark = linkPasteChoices("https://example.com/a").find(
      (c) => c.kind === "bookmark",
    )!;
    expect(bookmark.markdown).toBe("```bookmark\nhttps://example.com/a\n```");
  });

  it("keeps the selected text and links it", () => {
    const url = linkPasteChoices("https://example.com", "read this").find(
      (c) => c.kind === "url",
    )!;
    expect(url.markdown).toBe("[read this](https://example.com)");
  });

  it("uses the bare address when nothing is selected", () => {
    const url = linkPasteChoices("https://example.com").find(
      (c) => c.kind === "url",
    )!;
    expect(url.markdown).toBe("https://example.com");
  });

  it("labels a mention with the host", () => {
    const mention = linkPasteChoices("https://www.example.com/a/b").find(
      (c) => c.kind === "mention",
    )!;
    expect(mention.markdown).toBe("[example.com](https://www.example.com/a/b)");
  });

  it("escapes brackets in the selected text so the link can't be broken out of", () => {
    const url = linkPasteChoices("https://example.com", "a [b] c").find(
      (c) => c.kind === "url",
    )!;
    expect(url.markdown).toBe("[a \\[b\\] c](https://example.com)");
  });

  it("wraps a target containing parentheses so it stays one link", () => {
    // Only the `[text](target)` forms need this; a bare URL is left alone
    // because GFM's autolinker balances the parentheses itself.
    const mention = linkPasteChoices("https://e.com/a_(b)").find(
      (c) => c.kind === "mention",
    )!;
    expect(mention.markdown).toBe("[e.com](<https://e.com/a_(b)>)");
    const bare = linkPasteChoices("https://e.com/a_(b)").find(
      (c) => c.kind === "url",
    )!;
    expect(bare.markdown).toBe("https://e.com/a_(b)");
  });

  it("agrees with isEmbeddable about what can be played", () => {
    expect(isEmbeddable("https://youtu.be/dQw4w9WgXcQ")).toBe(true);
    expect(isEmbeddable("https://example.com/article")).toBe(false);
  });
});

describe("linkSelectionChoices", () => {
  it("leads with the inline link, which is the point of selecting a URL", () => {
    const [first] = linkSelectionChoices("https://example.com/post");
    expect(first.kind).toBe("mention");
    expect(first.label).toBe("インライン");
    expect(first.markdown).toBe("[example.com](https://example.com/post)");
  });

  it("drops the plain-URL choice, which would rewrite the text as itself", () => {
    // Paste offers it because the address is a real outcome there. Here the
    // address is already what is selected.
    expect(linkSelectionChoices("https://example.com").map((c) => c.kind)).not.toContain(
      "url",
    );
  });

  it("keeps the rest of the paste menu, in its order", () => {
    expect(linkSelectionChoices("https://example.com/post").map((c) => c.kind)).toEqual([
      "mention",
      "bookmark",
      "import",
    ]);
  });

  it("still offers an embed where there is something to embed", () => {
    expect(linkSelectionChoices("https://youtu.be/dQw4w9WgXcQ").map((c) => c.kind)).toEqual([
      "mention",
      "embed",
      "bookmark",
    ]);
  });

  it("escapes a target the same way the paste menu does", () => {
    const [inline] = linkSelectionChoices("https://e.com/a_(b)");
    expect(inline.markdown).toBe("[e.com](<https://e.com/a_(b)>)");
  });
});
