// Give every heading in a rendered note an id, so `#見出し` has something to
// land on.
//
// Ids were set by the heading component as it rendered, one heading at a time,
// which cannot number repeats: two "メモ" sections both got `id="メモ"`. This
// sees the whole document at once and numbers them the way GitHub does
// (`メモ`, `メモ-1`), through the same slugger the outline uses.
//
// After the sanitiser, which would otherwise prefix these with
// `user-content-` as it does every id a note supplies. A heading that already
// has an id — raw HTML that set one — keeps it.

import type { Element, ElementContent, Root } from "hast";

import { createSlugger } from "@/lib/markdown/slug";

const HEADING = /^h[1-6]$/;

function text(node: ElementContent | Element): string {
  if (node.type === "text") return node.value;
  if (node.type === "element") return node.children.map(text).join("");
  return "";
}

export function assignHeadingIds(tree: Root): void {
  const slug = createSlugger();
  const visit = (nodes: Root["children"] | ElementContent[]) => {
    for (const node of nodes) {
      if (node.type !== "element") continue;
      if (HEADING.test(node.tagName)) {
        const own = node.properties?.id;
        const id = slug(text(node));
        if (typeof own !== "string" || own === "") {
          node.properties = { ...node.properties, id };
        }
        continue;
      }
      visit(node.children);
    }
  };
  visit(tree.children);
}

export function rehypeHeadingIds() {
  return (tree: Root) => {
    assignHeadingIds(tree);
  };
}
