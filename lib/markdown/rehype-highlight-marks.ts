// `==text==` — Obsidian's highlight — drawn as <mark>.
//
// GFM has no such syntax, so `==` arrives here as plain text. This runs on
// the rendered tree after the sanitizer (lib/markdown/registry.tsx) and wraps
// what lies between an opening and a closing `==` in a <mark>, including
// markup in between: `==see **this**==` highlights the bold word too. Both
// `==` must sit in the same paragraph (the same parent), with no space just
// inside either, as Obsidian reads them. Code is left alone.

import type { Element, ElementContent, Root, Text } from "hast";
import { visit } from "unist-util-visit";

const SKIP = new Set(["code", "pre", "kbd", "samp", "script", "style", "textarea", "mark"]);

/** Position of a usable `==` in `value` at or after `from`, as an opener or closer. */
function findMarker(value: string, from: number, role: "open" | "close"): number {
  for (let i = value.indexOf("==", from); i !== -1; i = value.indexOf("==", i + 1)) {
    const before = value[i - 1];
    const after = value[i + 2];
    if (before === "=" || after === "=" || before === "\\") continue;
    if (role === "open" && (after === undefined || /\s/.test(after))) {
      // An opener at the very end of a text node is fine when an element
      // follows (`==**bold**==`); the caller checks that.
      if (after === undefined) return i;
      continue;
    }
    if (role === "close" && (before === undefined || /\s/.test(before))) {
      if (before === undefined) return i;
      continue;
    }
    return i;
  }
  return -1;
}

function text(value: string): Text {
  return { type: "text", value };
}

/** Wrap the highlights inside one parent's children; returns the new list. */
function wrapChildren(children: ElementContent[]): ElementContent[] {
  const out: ElementContent[] = [];
  let i = 0;
  while (i < children.length) {
    const node = children[i];
    if (node.type !== "text") {
      out.push(node);
      i += 1;
      continue;
    }
    const open = findMarker(node.value, 0, "open");
    if (open === -1) {
      out.push(node);
      i += 1;
      continue;
    }
    // An opener with nothing after it in this text node needs an element next.
    if (open + 2 === node.value.length && (i + 1 >= children.length || children[i + 1].type === "text")) {
      out.push(node);
      i += 1;
      continue;
    }
    // Look for the closer: first in the rest of this text node, then in the
    // text nodes that follow, at this level.
    const sameClose = findMarker(node.value, open + 3, "close");
    if (sameClose !== -1) {
      const before = node.value.slice(0, open);
      const inner = node.value.slice(open + 2, sameClose);
      const after = node.value.slice(sameClose + 2);
      if (before) out.push(text(before));
      out.push({ type: "element", tagName: "mark", properties: {}, children: [text(inner)] });
      // The rest of this text may hold more highlights: look at it again.
      if (after) {
        children = children.slice();
        children[i] = text(after);
      } else {
        i += 1;
      }
      continue;
    }
    let closeAt = -1;
    let closeIndex = -1;
    for (let j = i + 1; j < children.length; j++) {
      const c = children[j];
      if (c.type !== "text") continue;
      const at = findMarker(c.value, 0, "close");
      if (at !== -1) {
        closeAt = at;
        closeIndex = j;
        break;
      }
    }
    if (closeIndex === -1) {
      out.push(node);
      i += 1;
      continue;
    }
    const before = node.value.slice(0, open);
    const head = node.value.slice(open + 2);
    const closer = children[closeIndex] as Text;
    const tail = closer.value.slice(0, closeAt);
    const after = closer.value.slice(closeAt + 2);
    const inner: ElementContent[] = [
      ...(head ? [text(head)] : []),
      ...children.slice(i + 1, closeIndex),
      ...(tail ? [text(tail)] : []),
    ];
    if (before) out.push(text(before));
    out.push({ type: "element", tagName: "mark", properties: {}, children: inner });
    if (after) {
      children = [...children.slice(0, closeIndex), text(after), ...children.slice(closeIndex + 1)];
      i = closeIndex;
    } else {
      i = closeIndex + 1;
    }
  }
  return out;
}

export function rehypeHighlightMarks() {
  return (tree: Root) => {
    visit(tree, "element", (node: Element) => {
      if (SKIP.has(node.tagName)) return "skip";
      if (!node.children.some((c) => c.type === "text" && c.value.includes("=="))) return;
      node.children = wrapChildren(node.children as ElementContent[]);
    });
  };
}
