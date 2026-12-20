import type { Root, RootContent } from "hast";

// Wrap each top-level block in a <div data-block-start data-block-end> carrying
// its 1-based source line range, so the read view can hang a drag handle off it
// and reorder the underlying Markdown. Only direct children of the root are
// wrapped (so a <p> inside a list item never gets its own handle), and only
// those the parser tracked a position for (raw-HTML nodes without a position
// are left alone). Wrapping preserves the prose spacing, which is driven by
// `.websidian-prose > * + *` — the wrappers simply become the direct children.
export function rehypeBlockRanges() {
  return (tree: Root) => {
    tree.children = tree.children.map((child): RootContent => {
      if (child.type !== "element") return child;
      const start = child.position?.start?.line;
      const end = child.position?.end?.line;
      if (!start || !end) return child;
      return {
        type: "element",
        tagName: "div",
        properties: { dataBlockStart: String(start), dataBlockEnd: String(end) },
        children: [child],
        position: child.position,
      };
    });
  };
}
