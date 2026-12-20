import { describe, expect, it } from "vitest";

import { parseDoc, parseDocsSettings, sortDocPages, type DocPage } from "@/lib/docs/loader";

function page(overrides: Partial<DocPage>): DocPage {
  return {
    slug: "slug",
    title: "Title",
    group: "",
    order: 0,
    description: "",
    body: "",
    toc: [],
    ...overrides,
  };
}

describe("parseDocsSettings", () => {
  it("reads a valid groupOrder array", () => {
    expect(parseDocsSettings('{"groupOrder": ["A", "B"]}')).toEqual({
      groupOrder: ["A", "B"],
    });
  });

  it("defaults to an empty groupOrder for invalid JSON", () => {
    expect(parseDocsSettings("not json")).toEqual({ groupOrder: [] });
  });

  it("defaults to an empty groupOrder when the key is missing", () => {
    expect(parseDocsSettings("{}")).toEqual({ groupOrder: [] });
  });

  it("drops non-string entries rather than failing the whole file", () => {
    expect(parseDocsSettings('{"groupOrder": ["A", 42, null, "B"]}')).toEqual({
      groupOrder: ["A", "B"],
    });
  });

  it("defaults to an empty groupOrder when groupOrder isn't an array", () => {
    expect(parseDocsSettings('{"groupOrder": "A"}')).toEqual({ groupOrder: [] });
  });
});

describe("sortDocPages", () => {
  it("orders groups per groupOrder, ignoring each page's own order across groups", () => {
    const pages = [
      page({ slug: "b1", group: "B", order: 1 }),
      page({ slug: "a1", group: "A", order: 5 }), // higher `order` than b1, but A ranks first
      page({ slug: "a2", group: "A", order: 1 }),
    ];
    const sorted = sortDocPages(pages, ["A", "B"]);
    expect(sorted.map((p) => p.slug)).toEqual(["a2", "a1", "b1"]);
  });

  it("sorts pages within a group by order, then title", () => {
    const pages = [
      page({ slug: "z", group: "A", order: 1, title: "Zeta" }),
      page({ slug: "a", group: "A", order: 1, title: "Alpha" }),
      page({ slug: "m", group: "A", order: 0, title: "Mu" }),
    ];
    const sorted = sortDocPages(pages, ["A"]);
    expect(sorted.map((p) => p.slug)).toEqual(["m", "a", "z"]);
  });

  it("puts groups missing from groupOrder after every listed group, sorted by name", () => {
    const pages = [
      page({ slug: "unlisted-b", group: "Zeta" }),
      page({ slug: "listed", group: "A" }),
      page({ slug: "unlisted-a", group: "Alpha" }),
    ];
    const sorted = sortDocPages(pages, ["A"]);
    expect(sorted.map((p) => p.slug)).toEqual(["listed", "unlisted-a", "unlisted-b"]);
  });

  it("reorders groups just by editing groupOrder, with no changes to page data", () => {
    const pages = [
      page({ slug: "a1", group: "A", order: 1 }),
      page({ slug: "b1", group: "B", order: 1 }),
    ];
    expect(sortDocPages(pages, ["A", "B"]).map((p) => p.slug)).toEqual(["a1", "b1"]);
    expect(sortDocPages(pages, ["B", "A"]).map((p) => p.slug)).toEqual(["b1", "a1"]);
  });

  it("does not mutate the input array", () => {
    const pages = [page({ slug: "b", group: "B" }), page({ slug: "a", group: "A" })];
    const original = [...pages];
    sortDocPages(pages, ["A", "B"]);
    expect(pages).toEqual(original);
  });
});

describe("parseDoc", () => {
  // The title now renders inline as its own element (DocPage), so a leading
  // `# heading` in the body — otherwise identical to what the read view
  // would show — must not survive into `body`, or it'd render twice.
  it("strips a leading heading that duplicates the frontmatter title", () => {
    const raw = ["---", "title: Overview", "---", "", "# Overview", "", "Body text."].join("\n");
    const doc = parseDoc("overview", raw);
    expect(doc.title).toBe("Overview");
    expect(doc.body).toBe("Body text.");
  });

  it("strips a leading heading even when its text differs from the frontmatter title", () => {
    // Regression case: docs/overview.md's frontmatter title ("概要") used to
    // disagree with its body's own `# UbikNote is 何？` — whichever text
    // rendered inline should be the one canonical title, not a leftover.
    const raw = ["---", "title: 概要", "---", "", "# Something else entirely", "", "Body."].join("\n");
    const doc = parseDoc("overview", raw);
    expect(doc.title).toBe("概要");
    expect(doc.body).toBe("Body.");
  });

  it("derives the title from the leading heading when frontmatter has none, and still strips it", () => {
    const raw = ["# Derived Title", "", "Body."].join("\n");
    const doc = parseDoc("slug", raw);
    expect(doc.title).toBe("Derived Title");
    expect(doc.body).toBe("Body.");
  });

  it("leaves the body untouched when it has no leading heading", () => {
    const raw = ["---", "title: No Heading Here", "---", "", "Just a paragraph."].join("\n");
    const doc = parseDoc("slug", raw);
    expect(doc.title).toBe("No Heading Here");
    expect(doc.body).toBe("Just a paragraph.");
  });

  it("does not strip a `#` that only appears later in the body", () => {
    const raw = ["---", "title: Title", "---", "", "Intro text.", "", "# Not the leading heading"].join(
      "\n",
    );
    const doc = parseDoc("slug", raw);
    expect(doc.body).toBe("Intro text.\n\n# Not the leading heading");
  });

  it("omits the leading h1 from the on-page toc (unaffected by stripping — h1 was already excluded)", () => {
    const raw = ["# Title", "", "## Section"].join("\n");
    const doc = parseDoc("slug", raw);
    expect(doc.toc).toEqual([{ depth: 2, text: "Section", slug: "section" }]);
  });
});
