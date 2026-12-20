// Turning a fetched web page into the Markdown of the thing you came for.
//
// A page is mostly not its article: navigation, a cookie banner, a footer of
// links, three "related posts" rails. Converting the whole document gives a
// note nobody wants to read, so this narrows to the article first and converts
// only that.
//
// The narrowing is deliberately simple, and in this order:
//
//   1. Drop what is never article text — scripts, styles, forms, and the
//      landmark elements (nav / header / footer / aside), plus anything whose
//      class or id names itself as furniture.
//   2. Walk down from <body> while one child still holds nearly all of the
//      text. That lands on the tightest wrapper around the prose without the
//      usual trap of "the parent always scores higher than the child".
//   3. Score with link density, so a column of link text loses to a column of
//      sentences even when it is longer.
//
// It is a heuristic and will occasionally clip a sidebar in or a pull-quote
// out. That is the trade for having no headless browser and no third-party
// extractor in the bundle: everything here is the unified stack the renderer
// already uses.

import type { Element, Parent, Root, RootContent } from "hast";
import rehypeParse from "rehype-parse";
import rehypeRemark from "rehype-remark";
import remarkGfm from "remark-gfm";
import remarkStringify from "remark-stringify";
import { unified } from "unified";

import { parseLinkMetadata } from "@/lib/markdown/link-metadata";
import {
  cellBreakHandlers,
  rehypeInlineCells,
} from "@/lib/markdown/rehype-inline-cells";

/** Elements that never carry article text. */
const DROP_TAGS = new Set([
  "script",
  "style",
  "noscript",
  "template",
  "svg",
  "canvas",
  "form",
  "button",
  "input",
  "select",
  "textarea",
  "iframe",
  "nav",
  "aside",
  "footer",
  "header",
  "dialog",
]);

/** Class/id names that announce furniture rather than content. */
const NOISE =
  /(^|[-_\s])(nav|navbar|menu|sidebar|side-bar|footer|header|masthead|breadcrumb|comment|comments|share|social|promo|banner|cookie|consent|newsletter|subscribe|signup|related|recommend|popular|ranking|pager|pagination|toc|advert|ads?)([-_\s]|$)/i;

/** Class/id names that announce the article itself. */
const CONTENT = /(^|[-_\s])(article|content|entry|post|story|main|body|markdown|prose)([-_\s]|$)/i;

const parser = unified().use(rehypeParse);

const toMarkdown = unified()
  // Same reason as the paste path: a list inside a table cell has to become one
  // line, or it takes the table apart on the way out.
  .use(rehypeInlineCells)
  .use(rehypeRemark, { handlers: cellBreakHandlers })
  .use(remarkGfm)
  .use(remarkStringify, {
    bullet: "-",
    emphasis: "_",
    strong: "*",
    fence: "`",
    fences: true,
    listItemIndent: "one",
    rule: "-",
  });

function isElement(node: RootContent | Root): node is Element {
  return node.type === "element";
}

function classAndId(el: Element): string {
  const { className, id } = el.properties ?? {};
  const classes = Array.isArray(className) ? className.join(" ") : String(className ?? "");
  return `${classes} ${String(id ?? "")}`.trim();
}

/** Text length of a subtree, and how much of it sits inside links. */
function measure(node: RootContent, inLink = false): { text: number; link: number } {
  if (node.type === "text") {
    const n = node.value.trim().length;
    return { text: n, link: inLink ? n : 0 };
  }
  if (!("children" in node)) return { text: 0, link: 0 };
  const linked = inLink || (isElement(node) && node.tagName === "a");
  let text = 0;
  let link = 0;
  for (const child of node.children) {
    const m = measure(child, linked);
    text += m.text;
    link += m.link;
  }
  return { text, link };
}

/**
 * How much this subtree looks like prose. Link-dense text counts for little —
 * that is how a list of headlines loses to a shorter run of sentences — and a
 * name that says "article" or "furniture" nudges the result either way.
 */
function score(el: Element): number {
  const { text, link } = measure(el);
  if (text === 0) return 0;
  const density = link / text;
  // Past half link text this is a list of somewhere else — a nav, a rail of
  // headlines, a tag cloud — and no length of it should outweigh prose.
  let value = density > 0.5 ? text * 0.1 : text * (1 - 0.7 * density);
  const name = classAndId(el);
  if (el.tagName === "article" || el.tagName === "main") value *= 1.5;
  else if (CONTENT.test(name)) value *= 1.2;
  if (NOISE.test(name)) value *= 0.2;
  return value;
}

/** Remove the furniture in place. */
function prune(node: Parent): void {
  node.children = node.children.filter((child) => {
    if (!isElement(child)) return true;
    if (DROP_TAGS.has(child.tagName)) return false;
    if (child.properties?.hidden === true) return false;
    if (child.properties?.ariaHidden === "true") return false;
    // A landmark role names furniture as surely as the tag does.
    const role = String(child.properties?.role ?? "");
    if (role === "navigation" || role === "banner" || role === "complementary") {
      return false;
    }
    if (NOISE.test(classAndId(child)) && !CONTENT.test(classAndId(child))) return false;
    return true;
  });
  for (const child of node.children) {
    if ("children" in child) prune(child as Parent);
  }
}

function firstElement(root: Root, tagName: string): Element | null {
  let found: Element | null = null;
  const walk = (node: Root | RootContent) => {
    if (found) return;
    if (isElement(node) && node.tagName === tagName) {
      found = node;
      return;
    }
    if ("children" in node) for (const child of node.children) walk(child);
  };
  walk(root);
  return found;
}

/**
 * The tightest element that still holds essentially all the page's prose.
 *
 * Descending only while a single child keeps ~85% of the parent's score is what
 * avoids the classic failure of "score every element and take the max", which
 * always answers `<body>`: a parent contains its children's text, so it can
 * never score lower.
 */
export function findArticleRoot(root: Root): Element | null {
  const start = firstElement(root, "article") ?? firstElement(root, "main") ?? firstElement(root, "body");
  if (!start) return null;
  let current: Element = start;
  for (;;) {
    const best = current.children
      .filter(isElement)
      .map((el) => ({ el, value: score(el) }))
      .sort((a, b) => b.value - a.value)[0];
    if (!best || best.value < score(current) * 0.85) return current;
    current = best.el;
  }
}

/**
 * Rewrite every link and image target against the page it came from, and drop
 * the ones that can't survive the trip: a relative link is meaningless once the
 * text is in a note, and a `javascript:` or `data:` target has no business
 * there at all. An anchor that loses its target keeps its words — the sentence
 * it sits in should still read.
 */
function absolutize(node: Parent, pageUrl: string): void {
  const resolved = (raw: unknown): string | null => {
    if (typeof raw !== "string" || raw.trim() === "") return null;
    try {
      const url = new URL(raw.trim(), pageUrl);
      if (url.protocol !== "http:" && url.protocol !== "https:") return null;
      return url.toString();
    } catch {
      return null;
    }
  };

  const next: RootContent[] = [];
  for (const child of node.children) {
    if (!isElement(child)) {
      next.push(child);
      continue;
    }
    if (child.tagName === "a") {
      const href = resolved(child.properties?.href);
      if (href) child.properties = { ...child.properties, href };
      else {
        // Unusable target: keep the words, lose the link.
        absolutize(child, pageUrl);
        next.push(...child.children);
        continue;
      }
    } else if (child.tagName === "img") {
      const src =
        resolved(child.properties?.src) ??
        // Lazy-loaded images keep the real address here until scripts run,
        // and scripts never run for us.
        resolved(child.properties?.dataSrc);
      if (!src) continue;
      child.properties = { ...child.properties, src, srcSet: undefined };
    }
    absolutize(child, pageUrl);
    next.push(child);
  }
  node.children = next;
}

/** Drop a leading heading that just repeats the title we already print. */
function dropDuplicateHeading(root: Element, title: string | null): void {
  if (!title) return;
  const first = root.children.find(isElement);
  if (!first || !/^h[12]$/.test(first.tagName)) return;
  const text = measureText(first).replace(/\s+/g, " ").trim();
  if (text && title.replace(/\s+/g, " ").trim().startsWith(text)) {
    root.children = root.children.filter((child) => child !== first);
  }
}

function measureText(node: RootContent): string {
  if (node.type === "text") return node.value;
  if (!("children" in node)) return "";
  return node.children.map(measureText).join("");
}

export type Article = {
  /** The page's title, or null when it has none worth using. */
  title: string | null;
  /** The article body as Markdown. Empty when nothing readable was found. */
  markdown: string;
};

/** Extract the readable article from a fetched page. */
export function extractArticle(html: string, pageUrl: string): Article {
  const title = parseLinkMetadata(html, pageUrl).title;
  let markdown = "";
  try {
    const tree = parser.parse(html) as Root;
    prune(tree);
    const root = findArticleRoot(tree);
    if (root) {
      absolutize(root, pageUrl);
      dropDuplicateHeading(root, title);
      const mdast = toMarkdown.runSync({ type: "root", children: [root] });
      markdown = toMarkdown
        .stringify(mdast)
        .replace(/\n{3,}/g, "\n\n")
        .trim();
    }
  } catch {
    markdown = "";
  }
  return { title, markdown };
}
