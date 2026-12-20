import { describe, expect, it } from "vitest";
import type { Element, Root } from "hast";

import { CLOBBER_PREFIX, alignAnchorIds } from "@/lib/markdown/rehype-anchor-ids";

const el = (
  tagName: string,
  properties: Element["properties"],
  children: Element["children"] = [],
): Element => ({ type: "element", tagName, properties, children });

const root = (...children: Element[]): Root => ({ type: "root", children });

const hrefs = (tree: Root): (string | undefined)[] => {
  const out: (string | undefined)[] = [];
  const walk = (node: Root | Element) => {
    for (const child of node.children) {
      if (child.type !== "element") continue;
      if (child.tagName === "a") out.push(child.properties?.href as string | undefined);
      walk(child);
    }
  };
  walk(tree);
  return out;
};

describe("alignAnchorIds", () => {
  it("follows an id the sanitiser renamed", () => {
    // What a footnote looks like afterwards: the link still says `#fn-4`, the
    // thing it points at is called `user-content-fn-4`.
    const tree = root(
      el("a", { href: "#fn-4" }),
      el("li", { id: `${CLOBBER_PREFIX}fn-4` }),
    );
    alignAnchorIds(tree);
    expect(hrefs(tree)).toEqual([`#${CLOBBER_PREFIX}fn-4`]);
  });

  it("works the other way too, which is the ↩ beside the note", () => {
    const tree = root(
      el("li", { id: `${CLOBBER_PREFIX}fn-4` }, [el("a", { href: "#fnref-4" })]),
      el("sup", {}, [el("a", { href: "#fn-4", id: `${CLOBBER_PREFIX}fnref-4` })]),
    );
    alignAnchorIds(tree);
    expect(hrefs(tree)).toEqual([
      `#${CLOBBER_PREFIX}fnref-4`,
      `#${CLOBBER_PREFIX}fn-4`,
    ]);
  });

  it("leaves a link that already lands on something", () => {
    // Heading ids are given at render and never renamed, so a note's own
    // `[jump](#summary)` has to be left exactly as written.
    const tree = root(el("a", { href: "#summary" }), el("h2", { id: "summary" }));
    alignAnchorIds(tree);
    expect(hrefs(tree)).toEqual(["#summary"]);
  });

  it("leaves a link that lands on nothing either way", () => {
    const tree = root(el("a", { href: "#nowhere" }), el("h2", { id: "summary" }));
    alignAnchorIds(tree);
    expect(hrefs(tree)).toEqual(["#nowhere"]);
  });

  it("prefers the name as written over the renamed one", () => {
    // Both exist: the link means the one it names.
    const tree = root(
      el("a", { href: "#x" }),
      el("h2", { id: "x" }),
      el("li", { id: `${CLOBBER_PREFIX}x` }),
    );
    alignAnchorIds(tree);
    expect(hrefs(tree)).toEqual(["#x"]);
  });

  it("leaves everything that is not an in-page link", () => {
    const tree = root(
      el("a", { href: "https://example.com/#fn-4" }),
      el("a", { href: "#" }),
      el("a", {}),
      el("li", { id: `${CLOBBER_PREFIX}fn-4` }),
    );
    alignAnchorIds(tree);
    expect(hrefs(tree)).toEqual(["https://example.com/#fn-4", "#", undefined]);
  });

  it("does nothing to a tree with no ids at all", () => {
    const tree = root(el("a", { href: "#fn-4" }));
    alignAnchorIds(tree);
    expect(hrefs(tree)).toEqual(["#fn-4"]);
  });
});
