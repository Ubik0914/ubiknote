// `![[Note]]` and `![[Note#Heading]]`: another note's text, drawn inside this
// one — Obsidian's note embeds (transclusion).
//
// Three parts, all here so they agree with each other:
//
//  - lib/markdown/transform.ts writes an embed of a *note* (rather than an
//    attachment) as a Markdown image whose title is NOTE_EMBED_TITLE and whose
//    address is the note's own link. An image is what gets it through the
//    sanitizer untouched, exactly as attachments do.
//  - rehypeNoteEmbeds (below) runs after the sanitizer. An embed that stands
//    on a line of its own is lifted out of its paragraph, because a note is
//    block content and a <p> cannot hold one; an embed in the middle of a
//    sentence becomes an ordinary link to the note.
//  - components/note-embed.tsx draws it: reads the note, cuts out the section
//    a `#Heading` names (sectionOf), and renders it — with a depth limit and a
//    check for a note that, through its embeds, includes itself.

import type { Element, ElementContent, Root } from "hast";
import { visit } from "unist-util-visit";

import { slugify } from "@/lib/markdown/slug";

/** The image title that marks an embedded note. */
export const NOTE_EMBED_TITLE = "wsd-note-embed";

/** How many embeds deep a note may draw before it shows links instead. */
export const MAX_EMBED_DEPTH = 3;

const HEADING_RE = /^ {0,3}(#{1,6})[ \t]+(.*?)[ \t#]*$/;
const FENCE_RE = /^ {0,3}(`{3,}|~{3,})/;

/**
 * The part of `markdown` under the heading named `heading`: that heading's
 * line and everything up to the next heading of the same or a higher level.
 * Matched the way links to sections are (by slug), so `![[Note#Step 2: set up]]`
 * finds `## Step 2: Set up`. Null when the note has no such heading.
 */
export function sectionOf(markdown: string, heading: string): string | null {
  const want = slugify(heading);
  if (!want) return null;
  const lines = markdown.split("\n");
  let fence: string | null = null;
  let start = -1;
  let level = 0;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const f = FENCE_RE.exec(line);
    if (f) {
      if (fence === null) fence = f[1][0];
      else if (f[1][0] === fence) fence = null;
      continue;
    }
    if (fence !== null) continue;
    const h = HEADING_RE.exec(line);
    if (!h) continue;
    if (start === -1) {
      if (slugify(h[2]) === want) {
        start = i;
        level = h[1].length;
      }
      continue;
    }
    if (h[1].length <= level) return lines.slice(start, i).join("\n").replace(/\s+$/, "");
  }
  if (start === -1) return null;
  return lines.slice(start).join("\n").replace(/\s+$/, "");
}

/** The note path and section an embed's address names, given the note link prefix. */
export function parseEmbedHref(href: string): { pathname: string; section: string } {
  const hash = href.indexOf("#");
  if (hash === -1) return { pathname: href, section: "" };
  let section = href.slice(hash + 1);
  try {
    section = decodeURIComponent(section);
  } catch {
    // Leave a malformed escape as it is.
  }
  return { pathname: href.slice(0, hash), section };
}

function isEmbedImage(node: ElementContent): node is Element {
  return (
    node.type === "element" &&
    node.tagName === "img" &&
    node.properties?.title === NOTE_EMBED_TITLE
  );
}

function isBlank(node: ElementContent): boolean {
  return node.type === "text" && node.value.trim() === "";
}

function isBreak(node: ElementContent): boolean {
  return node.type === "element" && node.tagName === "br";
}

/** An embed that is not on a line of its own: a plain link to the note. */
function asLink(img: Element): Element {
  const alt = typeof img.properties?.alt === "string" ? img.properties.alt : "";
  return {
    type: "element",
    tagName: "a",
    properties: { href: img.properties?.src as string },
    children: [{ type: "text", value: alt }],
  };
}

function host(img: Element): Element {
  return {
    type: "element",
    tagName: "div",
    properties: { className: ["wsd-note-embed-host"] },
    children: [img],
  };
}

/**
 * Splits a paragraph at its line breaks, and every line that is nothing but a
 * note embed becomes a block of its own between the paragraph's other lines.
 * Returns null when the paragraph has no such line.
 */
function splitParagraph(p: Element): Element[] | null {
  const lines: ElementContent[][] = [[]];
  for (const child of p.children) {
    if (isBreak(child)) lines.push([]);
    else lines[lines.length - 1].push(child);
  }
  const standalone = (line: ElementContent[]) => {
    const solid = line.filter((n) => !isBlank(n));
    return solid.length === 1 && isEmbedImage(solid[0]) ? (solid[0] as Element) : null;
  };
  if (!lines.some(standalone)) return null;

  const trim = (line: ElementContent[]) => {
    let a = 0;
    let b = line.length;
    while (a < b && isBlank(line[a])) a += 1;
    while (b > a && isBlank(line[b - 1])) b -= 1;
    return line.slice(a, b);
  };
  const out: Element[] = [];
  let run: ElementContent[][] = [];
  const flush = () => {
    const kept = run.map(trim).filter((l) => l.length > 0);
    run = [];
    if (kept.length === 0) return;
    const children = kept.flatMap((line, i): ElementContent[] =>
      i === 0
        ? line
        : [{ type: "element", tagName: "br", properties: {}, children: [] }, { type: "text", value: "\n" }, ...line],
    );
    out.push({ ...p, children });
  };
  for (const line of lines) {
    const embed = standalone(line);
    if (embed) {
      flush();
      out.push(host(embed));
    } else {
      run.push(line);
    }
  }
  flush();
  return out;
}

export function rehypeNoteEmbeds() {
  return (tree: Root) => {
    visit(tree, "element", (node: Element, index, parent) => {
      if (node.tagName !== "p" || !parent || index === undefined) return;
      const parts = splitParagraph(node);
      if (parts) {
        parent.children.splice(index, 1, ...parts);
        // The new nodes have nothing left to split; carry on after them.
        return index + parts.length;
      }
      // Embeds that share their line with words: links.
      node.children = node.children.map((c) => (isEmbedImage(c) ? asLink(c) : c));
    });
  };
}
