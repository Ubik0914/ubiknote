// Plain-text citations — `[1]` written into a sentence, with the sources
// listed further down — made into links to the source they number.
//
// GFM footnotes (`[^1]`) link themselves. But notes written by an AI, copied
// from one, or kept the way a paper is cited use the bare `[1]`, and the read
// view showed it as three characters that went nowhere, with the source it
// meant a scroll away.
//
// What a number points at, first found wins:
//   1. A line that starts with it — a list item or paragraph beginning
//      `[1]`, or a line inside one after a line break. That is how a list of
//      sources is written when it is written by hand.
//   2. Item n of a numbered list under a sources heading (参考, 出典,
//      References, Sources, …): `1. https://…`, the other way to write one.
//   3. A GFM footnote labelled with the same number.
// A number with nothing to point at stays text: a link to nowhere is worse
// than none.
//
// Runs after the sanitiser, so the ids it adds are not prefixed and the
// classes it sets survive.

import type { Element, ElementContent, Root, Text } from "hast";

/** Where a jump to source n lands. */
export const citeId = (n: number) => `cite-${n}`;

const SOURCES_HEADING =
  /参考|出典|引用|文献|ソース|情報源|脚注|references?|sources?|citations?|bibliography|footnotes?|notes?/i;
/** A citation: `[1]`, or several in one pair of brackets, `[1, 3]`. */
const CITATION = /\[(\d{1,3}(?:\s*[,，、]\s*\d{1,3})*)\]/g;
/** A line that starts with a source number. */
const LINE_MARKER = /^\s*\[(\d{1,3})\]/;
/** Where a citation is part of something else and must stay as written. */
const SKIP = new Set(["a", "code", "pre", "kbd", "samp", "script", "style", "svg", "math"]);

const isElement = (node: unknown): node is Element =>
  (node as { type?: string })?.type === "element";

function textOf(node: Element | ElementContent): string {
  if (node.type === "text") return node.value;
  if (node.type !== "element") return "";
  return node.children.map(textOf).join("");
}

function isHeading(el: Element): number {
  const m = /^h([1-6])$/.exec(el.tagName);
  return m ? Number(m[1]) : 0;
}

/** The first text node in an element, depth-first, if it comes before any element with text. */
function leadingText(el: Element): Text | null {
  for (const child of el.children) {
    if (child.type === "text") {
      if (child.value.trim() === "") continue;
      return child;
    }
    if (child.type === "element") {
      if (SKIP.has(child.tagName)) return null;
      // A list item's paragraph, or a checkbox-less wrapper: look inside.
      if (child.tagName === "input") continue;
      return leadingText(child);
    }
  }
  return null;
}

function hasClass(el: Element, name: string): boolean {
  const c = el.properties?.className;
  return Array.isArray(c) ? c.includes(name) : c === name;
}

/**
 * Finds the targets, gives each its id, and returns the numbers it found.
 * Source lines' own leading markers are noted so they are not linked to
 * themselves.
 */
function collectTargets(tree: Root, ownMarkers: Set<Text>): Map<number, string> {
  const targets = new Map<number, string>();
  const claim = (n: number, el: Element) => {
    if (targets.has(n)) return;
    const id = citeId(n);
    el.properties = { ...el.properties, id };
    targets.set(n, id);
  };

  // 1. Lines that start with a marker.
  const visit = (parent: Root | Element) => {
    for (const child of parent.children) {
      if (!isElement(child) || SKIP.has(child.tagName)) continue;
      if (child.tagName === "li" || child.tagName === "p") {
        const lead = leadingText(child);
        const m = lead && LINE_MARKER.exec(lead.value);
        if (lead && m) {
          ownMarkers.add(lead);
          claim(Number(m[1]), child);
        }
        if (child.tagName === "p") markLinesAfterBreaks(child, claim, ownMarkers);
      }
      visit(child);
    }
  };
  visit(tree);

  // 2. Numbered lists under a sources heading.
  let inSources = 0;
  for (const node of tree.children) {
    if (!isElement(node)) continue;
    const level = isHeading(node);
    if (level) {
      if (SOURCES_HEADING.test(textOf(node).trim())) inSources = level;
      else if (inSources && level <= inSources) inSources = 0;
      continue;
    }
    if (inSources && node.tagName === "ol") {
      const start = Number(node.properties?.start ?? 1) || 1;
      node.children.filter(isElement).forEach((li, i) => {
        if (li.tagName === "li") claim(start + i, li);
      });
    }
  }

  // 3. GFM footnotes with a number for a label.
  const footnotes = (parent: Root | Element) => {
    for (const child of parent.children) {
      if (!isElement(child)) continue;
      const id = String(child.properties?.id ?? "");
      const m = /^(?:user-content-)?fn-(\d{1,3})$/.exec(id);
      if (child.tagName === "li" && m && !targets.has(Number(m[1])))
        targets.set(Number(m[1]), id);
      footnotes(child);
    }
  };
  footnotes(tree);
  return targets;
}

/**
 * A paragraph of sources, one per line (`[1] …<br>[2] …`): each line's marker
 * is wrapped in a span that carries the id, since the line has no element of
 * its own.
 */
function markLinesAfterBreaks(
  p: Element,
  claim: (n: number, el: Element) => void,
  ownMarkers: Set<Text>,
) {
  const out: ElementContent[] = [];
  let afterBreak = false;
  for (const child of p.children) {
    if (child.type === "element" && child.tagName === "br") {
      afterBreak = true;
      out.push(child);
      continue;
    }
    if (afterBreak && child.type === "text") {
      const value = child.value.replace(/^\n/, "");
      const m = LINE_MARKER.exec(value);
      if (m) {
        const lead = value.slice(0, m[0].length);
        const marker: Text = { type: "text", value: lead };
        ownMarkers.add(marker);
        const span: Element = {
          type: "element",
          tagName: "span",
          properties: { className: ["wsd-cite-source"] },
          children: [marker],
        };
        claim(Number(m[1]), span);
        if (child.value.startsWith("\n")) out.push({ type: "text", value: "\n" });
        out.push(span, { type: "text", value: value.slice(m[0].length) });
        afterBreak = false;
        continue;
      }
    }
    if (child.type !== "text" || child.value.trim() !== "") afterBreak = false;
    out.push(child);
  }
  p.children = out;
}

/** One citation's brackets around its linked numbers. */
function citationNodes(inner: string, targets: Map<number, string>): ElementContent[] | null {
  const parts = inner.split(/(\s*[,，、]\s*)/);
  const numbers = parts.filter((_, i) => i % 2 === 0).map(Number);
  if (!numbers.some((n) => targets.has(n))) return null;
  const mark = (value: string): Element => ({
    type: "element",
    tagName: "span",
    properties: { className: ["wsd-cite-mark"] },
    children: [{ type: "text", value }],
  });
  const nodes: ElementContent[] = [mark("[")];
  parts.forEach((part, i) => {
    if (i % 2 === 1) {
      nodes.push(mark(part));
      return;
    }
    const id = targets.get(Number(part));
    nodes.push(
      id
        ? {
            type: "element",
            tagName: "a",
            properties: { href: `#${id}`, className: ["wsd-cite"] },
            children: [{ type: "text", value: part }],
          }
        : { type: "text", value: part },
    );
  });
  nodes.push(mark("]"));
  return nodes;
}

function linkCitations(parent: Root | Element, targets: Map<number, string>, own: Set<Text>) {
  const out: Root["children"] = [];
  let changed = false;
  for (const child of parent.children) {
    if (isElement(child)) {
      if (!SKIP.has(child.tagName) && !hasClass(child, "katex")) linkCitations(child, targets, own);
      out.push(child);
      continue;
    }
    if (child.type !== "text" || !child.value.includes("[")) {
      out.push(child);
      continue;
    }
    // A source line's own number is where the link lands, not a link.
    let value = child.value;
    let lead = "";
    if (own.has(child)) {
      const m = LINE_MARKER.exec(value);
      if (m) {
        lead = value.slice(0, m[0].length);
        value = value.slice(m[0].length);
      }
    }
    const pieces: ElementContent[] = [];
    let last = 0;
    for (const m of value.matchAll(CITATION)) {
      const nodes = citationNodes(m[1], targets);
      if (!nodes) continue;
      if (m.index > last) pieces.push({ type: "text", value: value.slice(last, m.index) });
      pieces.push({
        type: "element",
        tagName: "span",
        properties: { className: ["wsd-cite-ref"] },
        children: nodes,
      });
      last = m.index + m[0].length;
    }
    if (pieces.length === 0) {
      out.push(child);
      continue;
    }
    changed = true;
    if (lead) out.push({ type: "text", value: lead });
    pieces.forEach((p) => out.push(p));
    if (last < value.length) out.push({ type: "text", value: value.slice(last) });
  }
  if (changed) parent.children = out as typeof parent.children;
}

/** Links `[n]` citations to their sources. Exported for its tests. */
export function linkPlainCitations(tree: Root): void {
  const own = new Set<Text>();
  const targets = collectTargets(tree, own);
  if (targets.size === 0) return;
  linkCitations(tree, targets, own);
}

export default function rehypeCitations() {
  return (tree: Root) => linkPlainCitations(tree);
}
