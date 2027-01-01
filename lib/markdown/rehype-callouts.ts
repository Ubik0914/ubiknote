// Obsidian-style callouts: a blockquote that opens with `[!type]`.
//
//   > [!warning] Before you deploy
//   > Run the migrations first.
//
// is drawn as a coloured box with an icon and a title, not as a grey quote.
// `[!type]-` starts it folded and `[!type]+` foldable but open; both become a
// <details>, so folding needs no script. The type picks the colour and the
// icon; Obsidian's aliases are accepted (`tldr` is `abstract`, `caution` is
// `warning`, …), and a type nobody knows is drawn as a note with its own name
// as the title, the way Obsidian draws it.
//
// The file keeps the blockquote exactly as written: this runs on the rendered
// tree, after the sanitizer (lib/markdown/registry.tsx), so the classes and
// attributes it adds are ours and the ones a note supplies are still vetted.

import type { Element, ElementContent, Root, Text } from "hast";
import { visit } from "unist-util-visit";

/** The callout types, each with the aliases that mean it. */
const TYPES: Record<string, readonly string[]> = {
  note: [],
  abstract: ["summary", "tldr"],
  info: [],
  todo: [],
  tip: ["hint", "important"],
  success: ["check", "done"],
  question: ["help", "faq"],
  warning: ["caution", "attention"],
  failure: ["fail", "missing"],
  danger: ["error"],
  bug: [],
  example: [],
  quote: ["cite"],
};

/** The canonical types, for a list of what can be written. */
export const CALLOUT_TYPES: readonly string[] = Object.keys(TYPES);

const CANONICAL = new Map<string, string>();
for (const [type, aliases] of Object.entries(TYPES)) {
  CANONICAL.set(type, type);
  for (const alias of aliases) CANONICAL.set(alias, type);
}

/** The canonical type for what a note wrote; unknown types draw as notes. */
export function calloutKind(written: string): string {
  return CANONICAL.get(written.toLowerCase()) ?? "note";
}

/** Lucide-style icon paths (24×24, stroked), one per canonical type. */
const ICONS: Record<string, string[]> = {
  note: ["M12 20h9", "M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z"],
  abstract: ["M9 3h6v4H9z", "M16 5h2a2 2 0 0 1 2 2v13a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2h2", "M9 12h6", "M9 16h6"],
  info: ["M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20Z", "M12 16v-4", "M12 8h.01"],
  todo: ["M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20Z", "m9 12 2 2 4-4"],
  tip: ["M8.5 14.5A2.5 2.5 0 0 0 11 12c0-1.38-.5-2-1-3-1.07-2.14-.22-4.05 2-6 .5 2.5 2 4.9 4 6.5 2 1.6 3 3.5 3 5.5a7 7 0 1 1-14 0c0-1.15.43-2.29 1-3a2.5 2.5 0 0 0 2.5 2.5Z"],
  success: ["M20 6 9 17l-5-5"],
  question: ["M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20Z", "M9.1 9a3 3 0 0 1 5.8 1c0 2-3 3-3 3", "M12 17h.01"],
  warning: ["m21.7 18-8-14a2 2 0 0 0-3.4 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.7-3Z", "M12 9v4", "M12 17h.01"],
  failure: ["M18 6 6 18", "m6 6 12 12"],
  danger: ["M13 2 3 14h9l-1 8 10-12h-9l1-8z"],
  bug: ["m8 2 1.9 1.9", "M14.1 3.9 16 2", "M9 7.1V6a3 3 0 1 1 6 0v1.1", "M12 20c-3.3 0-6-2.7-6-6v-3a4 4 0 0 1 4-4h4a4 4 0 0 1 4 4v3c0 3.3-2.7 6-6 6", "M12 20v-9", "M6.5 13H3", "M21 13h-3.5"],
  example: ["M8 6h13", "M8 12h13", "M8 18h13", "M3 6h.01", "M3 12h.01", "M3 18h.01"],
  quote: ["M3 21c3 0 7-1 7-8V5c0-1.25-.76-2-2-2H4c-1.25 0-2 .75-2 1.97V11c0 1.25.75 2 2 2 1 0 1 0 1 1v1c0 1-1 2-2 2s-1 .01-1 1.03V20c0 1 0 1 1 1z", "M15 21c3 0 7-1 7-8V5c0-1.25-.76-2-2-2h-4c-1.25 0-2 .75-2 1.97V11c0 1.25.75 2 2 2h.75c0 2.25.25 4-2.75 4v3c0 1 0 1 1 1z"],
};

function icon(kind: string): Element {
  return {
    type: "element",
    tagName: "svg",
    properties: {
      className: ["callout-icon"],
      width: 16,
      height: 16,
      viewBox: "0 0 24 24",
      fill: "none",
      stroke: "currentColor",
      strokeWidth: 2,
      strokeLinecap: "round",
      strokeLinejoin: "round",
      ariaHidden: "true",
    },
    children: (ICONS[kind] ?? ICONS.note).map((d) => ({
      type: "element",
      tagName: "path",
      properties: { d },
      children: [],
    })),
  };
}

/** `[!type]`, then an optional fold marker, then the rest of the line. */
const HEAD_RE = /^\[!([A-Za-z][\w-]*)\]([+-]?)[ \t]*/;

function isBreak(node: ElementContent): boolean {
  return node.type === "element" && node.tagName === "br";
}

function isBlank(node: ElementContent): boolean {
  return node.type === "text" && node.value.trim() === "";
}

/** Drop leading/trailing whitespace text and line breaks. */
function trimNodes(nodes: ElementContent[]): ElementContent[] {
  let start = 0;
  let end = nodes.length;
  while (start < end && (isBlank(nodes[start]) || isBreak(nodes[start]))) start += 1;
  while (end > start && (isBlank(nodes[end - 1]) || isBreak(nodes[end - 1]))) end -= 1;
  return nodes.slice(start, end);
}

function capitalise(s: string): string {
  return s.charAt(0).toUpperCase() + s.slice(1);
}

/**
 * Splits the first paragraph's first line off as the title. The paragraph's
 * first text node starts with the `[!type]` head, which is removed; whatever
 * else is on that line (text, links, emphasis) is the title; anything after
 * the line's end stays in the body as a paragraph of its own.
 */
function splitTitle(
  first: Element,
  head: RegExpExecArray,
): { title: ElementContent[]; rest: ElementContent[] } {
  const children = [...first.children];
  const lead = children[0] as Text;
  const afterHead = lead.value.slice(head[0].length);
  // A plain newline ends the line too, where remark-breaks is switched off.
  const nl = afterHead.indexOf("\n");
  if (nl !== -1) {
    const title: ElementContent[] = afterHead.slice(0, nl) ? [{ type: "text", value: afterHead.slice(0, nl) }] : [];
    const rest: ElementContent[] = [{ type: "text", value: afterHead.slice(nl + 1) }, ...children.slice(1)];
    return { title, rest };
  }
  const tail: ElementContent[] = afterHead ? [{ type: "text", value: afterHead }] : [];
  const remaining = [...tail, ...children.slice(1)];
  const br = remaining.findIndex(isBreak);
  if (br === -1) return { title: remaining, rest: [] };
  return { title: remaining.slice(0, br), rest: remaining.slice(br + 1) };
}

export function rehypeCallouts() {
  return (tree: Root) => {
    visit(tree, "element", (node: Element) => {
      if (node.tagName !== "blockquote") return;
      const firstIndex = node.children.findIndex((c) => c.type === "element");
      if (firstIndex === -1) return;
      const first = node.children[firstIndex] as Element;
      if (first.tagName !== "p") return;
      const lead = first.children[0];
      if (!lead || lead.type !== "text") return;
      const head = HEAD_RE.exec(lead.value);
      if (!head) return;

      const written = head[1];
      const kind = calloutKind(written);
      const fold = head[2];
      const { title, rest } = splitTitle(first, head);
      const titleNodes = trimNodes(title);
      const restNodes = trimNodes(rest);

      const body: ElementContent[] = [];
      if (restNodes.length > 0) body.push({ ...first, children: restNodes });
      body.push(...(node.children.slice(firstIndex + 1) as ElementContent[]));
      const hasBody = body.some((c) => !(c.type === "text" && c.value.trim() === ""));

      const titleInner: ElementContent[] = [
        icon(kind),
        {
          type: "element",
          tagName: "span",
          properties: { className: ["callout-title-text"] },
          children: titleNodes.length > 0 ? titleNodes : [{ type: "text", value: capitalise(written.toLowerCase()) }],
        },
      ];

      const foldable = fold === "+" || fold === "-";
      const titleEl: Element = {
        type: "element",
        tagName: foldable ? "summary" : "div",
        properties: { className: ["callout-title"] },
        children: titleInner,
      };
      const content: Element = {
        type: "element",
        tagName: "div",
        properties: { className: ["callout-content"] },
        children: body,
      };

      node.tagName = foldable ? "details" : "div";
      node.properties = {
        ...node.properties,
        className: ["callout"],
        dataCallout: kind,
        ...(foldable && fold === "+" ? { open: true } : {}),
      };
      node.children = hasBody ? [titleEl, content] : [titleEl];
    });
  };
}
