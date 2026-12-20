// Draw a table cell that holds a list as a list — including a nested one, and
// including one whose items are links.
//
// A GFM cell is inline-only: `- one<br>- two` parses as the literal text of two
// lines, never as a `<ul>`, because there is no block content inside a cell to
// parse. That is a limitation of the format, not of what people mean — a cell
// written that way is a list, and every note-taking app that supports it says
// so on screen while keeping the same text in the file.
//
// The work happens on nodes rather than text, which is what lets a cell full of
// links become a list of links: the marker is sliced off the line's leading
// text and everything after it is moved into the item unchanged. Indentation
// nests, so an item indented past the one above belongs under it.

import type { Element, ElementContent, Root } from "hast";
import { visit } from "unist-util-visit";

import { parseCellMarker } from "@/lib/markdown/table-cell";

/** One display line of a cell: its marker, and the nodes after it. */
type Line = {
  indent: number;
  ordered: boolean;
  nodes: ElementContent[];
};

function isBreak(node: ElementContent): boolean {
  return node.type === "element" && node.tagName === "br";
}

/**
 * Split a cell into lines, each carrying a marker. Returns null when any
 * non-empty line has none — a cell that is prose with a dash in it stays prose.
 */
function toLines(cell: Element): Line[] | null {
  const groups: ElementContent[][] = [[]];
  for (const node of cell.children as ElementContent[]) {
    if (isBreak(node)) groups.push([]);
    else groups[groups.length - 1].push(node);
  }

  const lines: Line[] = [];
  for (const group of groups) {
    const first = group[0];
    // An empty line between items is fine; anything else without a marker is
    // not a list.
    if (group.length === 0) continue;
    if (first.type !== "text") return null;
    const marker = parseCellMarker(first.value);
    if (!marker) {
      // A line of only whitespace is blank, not a broken item.
      if (group.length === 1 && first.value.trim() === "") continue;
      return null;
    }
    const rest: ElementContent[] = group.slice(1);
    if (marker.rest !== "") rest.unshift({ type: "text", value: marker.rest });
    lines.push({ indent: marker.indent, ordered: marker.ordered, nodes: rest });
  }
  return lines.length > 0 ? lines : null;
}

const list = (ordered: boolean): Element => ({
  type: "element",
  tagName: ordered ? "ol" : "ul",
  properties: { className: ["wsd-cell-list"] },
  children: [],
});

/**
 * Build the list, nesting by indent. A line indented past the one above opens a
 * sub-list under it; a line indented less closes back out to the nearest level
 * that fits, so an item that lines up with nothing lands at the closest one
 * rather than being dropped.
 */
function build(lines: Line[]): Element {
  const root = list(lines[0].ordered);
  const stack: { indent: number; el: Element }[] = [{ indent: lines[0].indent, el: root }];

  for (const line of lines) {
    while (stack.length > 1 && line.indent < stack[stack.length - 1].indent) {
      const parent = stack[stack.length - 2];
      if (line.indent > parent.indent) {
        // Indented less than the level it is in, but more than the one outside
        // it: hand-written indentation is rarely exact, so the line joins the
        // level it is closest to instead of opening a list of its own.
        stack[stack.length - 1].indent = line.indent;
        break;
      }
      stack.pop();
    }
    let top = stack[stack.length - 1];

    if (line.indent > top.indent) {
      // Deeper: the sub-list hangs off the item above it, which is where a
      // reader expects to find it.
      const parentItems = top.el.children as Element[];
      const owner = parentItems[parentItems.length - 1];
      if (owner) {
        const sub = list(line.ordered);
        owner.children.push(sub);
        top = { indent: line.indent, el: sub };
        stack.push(top);
      }
    }

    (top.el.children as ElementContent[]).push({
      type: "element",
      tagName: "li",
      properties: {},
      children: line.nodes,
    });
  }
  return root;
}

export function rehypeTableLists() {
  return (tree: Root) => {
    visit(tree, "element", (node: Element) => {
      if (node.tagName !== "td" && node.tagName !== "th") return;
      const lines = toLines(node);
      if (!lines) return;
      node.children = [build(lines)];
    });
  };
}
