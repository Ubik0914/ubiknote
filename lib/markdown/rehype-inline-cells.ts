// Flatten block content inside a table cell so the row survives conversion.
//
// A GFM row is one line, and a cell has no way to hold a paragraph or a list.
// So converting a real HTML table — pasted from a page, or read out of an
// imported article — used to break the table outright: the `<ul>` in a cell
// became `- one\n- two`, whose newline ended the row and left the rest of the
// table as loose text.
//
// This runs before the HTML→Markdown conversion and rewrites each cell's blocks
// as one line separated by `<br>`, which is the format the app already reads
// back as a list (see table-cell.ts). Inline markup is carried across as nodes,
// not re-serialized text, so a link inside a bullet stays a link.

import type { Element, ElementContent, Root } from "hast";
import type { Options } from "hast-util-to-mdast";
import { visit } from "unist-util-visit";

const BLOCK = new Set([
  "p",
  "div",
  "ul",
  "ol",
  "li",
  "blockquote",
  "h1",
  "h2",
  "h3",
  "h4",
  "h5",
  "h6",
  "pre",
]);

/**
 * The break between a cell's lines. It carries the next line's indent, because
 * indentation cannot travel as text: hast-util-to-mdast applies HTML whitespace
 * rules and drops leading spaces after a break, which flattened every nested
 * list on the way in. As part of the raw `<br>` it survives verbatim.
 */
const br = (indent: number): Element => ({
  type: "element",
  tagName: "br",
  properties: { dataCellBreak: "", dataCellIndent: String(indent) },
  children: [],
});

/**
 * Hand to `rehypeRemark` alongside this plugin.
 *
 * A `<br>` normally becomes an mdast `break`, and a hard break cannot exist
 * inside a table row — it serializes as a space, running the cell's lines back
 * together. The breaks this plugin inserts therefore become literal `<br>`
 * text in the Markdown, which is what the cell format is (see table-cell.ts).
 * Every other `<br>` keeps the ordinary meaning.
 */
export const cellBreakHandlers: Options["handlers"] = {
  br(_state, node) {
    if (node.properties?.dataCellBreak == null) return { type: "break" };
    const indent = Number(node.properties.dataCellIndent ?? 0);
    return {
      type: "html",
      value: `<br>${" ".repeat(Number.isFinite(indent) ? indent : 0)}`,
    };
  },
};

const text = (value: string): ElementContent => ({ type: "text", value });

/** One line of a cell: how far it is indented, and what is on it. */
type Line = { indent: number; nodes: ElementContent[] };

/**
 * Split a cell's content into display lines. Returns null when there was
 * nothing block-level in it — an ordinary cell is left exactly as it was.
 */
function toLines(cell: Element): Line[] | null {
  let sawBlock = false;
  const lines: Line[] = [{ indent: 0, nodes: [] }];
  const push = (node: ElementContent) => lines[lines.length - 1].nodes.push(node);
  const newline = (indent = 0) => lines.push({ indent, nodes: [] });

  const walk = (nodes: ElementContent[], depth: number) => {
    for (const node of nodes) {
      if (node.type !== "element" || !BLOCK.has(node.tagName)) {
        if (node.type === "element" && node.tagName === "br") newline();
        else push(node);
        continue;
      }
      sawBlock = true;
      const kids = node.children as ElementContent[];
      if (node.tagName === "ul" || node.tagName === "ol") {
        const ordered = node.tagName === "ol";
        let n = 0;
        for (const item of kids) {
          if (item.type !== "element" || item.tagName !== "li") continue;
          n += 1;
          if (lines[lines.length - 1].nodes.length > 0) newline(depth * 2);
          else lines[lines.length - 1].indent = depth * 2;
          push(text(`${ordered ? `${n}.` : "-"} `));
          walk(item.children as ElementContent[], depth + 1);
        }
        continue;
      }
      if (lines[lines.length - 1].nodes.length > 0) newline(depth * 2);
      walk(kids, depth);
    }
  };

  walk(cell.children as ElementContent[], 0);
  if (!sawBlock) return null;
  return lines.filter((line) => line.nodes.length > 0);
}

export function rehypeInlineCells() {
  return (tree: Root) => {
    visit(tree, "element", (node: Element) => {
      if (node.tagName !== "td" && node.tagName !== "th") return;
      const lines = toLines(node);
      if (!lines || lines.length === 0) return;
      node.children = lines.flatMap((line, i) =>
        i === 0 ? line.nodes : [br(line.indent), ...line.nodes],
      );
    });
  };
}
