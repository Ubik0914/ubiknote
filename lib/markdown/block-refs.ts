// Block references: `^id` at the end of a paragraph or list item names that
// block, and `[[Note#^id]]` / `![[Note#^id]]` link to or embed it — Obsidian's
// block links.
//
// In the file the marker stays where it was written. In the read view it is
// taken off the end of the block and becomes the block's id, so a link to
// `#^id` lands on it (components/note-view.tsx jumpToSection looks ids up as
// they are written). An embed of `#^id` shows just that block (blockOf).

import type { Element, Root, Text } from "hast";
import { visit } from "unist-util-visit";

/** `^id` at the end of a line: letters, digits and dashes, after a space. */
export const BLOCK_ID_RE = /(?:^|\s)\^([A-Za-z0-9-]+)\s*$/;

const BLOCKS = new Set(["p", "li", "blockquote", "td", "th", "h1", "h2", "h3", "h4", "h5", "h6"]);

/** The last text node directly or deeply at the end of `el`, before any nested list. */
function lastText(el: Element): { parent: Element; node: Text } | null {
  for (let i = el.children.length - 1; i >= 0; i--) {
    const c = el.children[i];
    if (c.type === "text") {
      if (c.value.trim() === "") continue;
      return { parent: el, node: c };
    }
    if (c.type === "element") {
      // A list item's own text comes before its nested list.
      if (c.tagName === "ul" || c.tagName === "ol") continue;
      if (c.tagName === "p") return lastText(c);
      return null;
    }
  }
  return null;
}

export function rehypeBlockRefs() {
  return (tree: Root) => {
    visit(tree, "element", (node: Element) => {
      if (!BLOCKS.has(node.tagName)) return;
      const end = lastText(node);
      if (!end) return;
      const m = BLOCK_ID_RE.exec(end.node.value);
      if (!m) return;
      end.node.value = end.node.value.slice(0, m.index).replace(/\s+$/, "");
      node.properties = { ...node.properties, id: `^${m[1]}` };
      node.properties.className = [
        ...((node.properties.className as string[] | undefined) ?? []),
        "wsd-block-ref",
      ];
    });
  };
}

/**
 * The block `^id` names in `markdown`, with the marker taken off: the
 * paragraph (its lines up to the blank lines around it), or for a list item
 * that item and the lines indented under it. Null when no line carries it.
 */
export function blockOf(markdown: string, id: string): string | null {
  const lines = markdown.split("\n");
  const re = new RegExp(`(?:^|\\s)\\^${id.replace(/[^A-Za-z0-9-]/g, "")}\\s*$`);
  const at = lines.findIndex((l) => re.test(l));
  if (at === -1) return null;
  const strip = (l: string) => l.replace(re, "").replace(/\s+$/, "");

  const item = /^(\s*)(?:[-*+]|\d+[.)])\s/.exec(lines[at]);
  if (item) {
    const indent = item[1].length;
    const out = [strip(lines[at]).slice(indent)];
    for (let i = at + 1; i < lines.length; i++) {
      const l = lines[i];
      if (l.trim() === "") break;
      const lead = l.length - l.trimStart().length;
      if (lead <= indent) break;
      out.push(l.slice(indent));
    }
    return out.join("\n");
  }

  let start = at;
  while (start > 0 && lines[start - 1].trim() !== "" && !/^\s*#{1,6}\s/.test(lines[start])) start -= 1;
  let end = at;
  while (end + 1 < lines.length && lines[end + 1].trim() !== "") end += 1;
  return lines
    .slice(start, end + 1)
    .map((l, i) => (start + i === at ? strip(l) : l))
    .join("\n");
}

/** A fresh id for a block that has none: short, and not already used in the note. */
export function newBlockId(markdown: string): string {
  const used = new Set([...markdown.matchAll(/\^([A-Za-z0-9-]+)\s*$/gm)].map((m) => m[1]));
  for (;;) {
    const id = Math.random().toString(36).slice(2, 8);
    if (!used.has(id)) return id;
  }
}
