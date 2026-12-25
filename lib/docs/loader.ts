import "server-only";

import { promises as fs } from "node:fs";
import path from "node:path";

import matter from "gray-matter";

import { docHeadings, type TocEntry } from "@/lib/docs/toc";

/** Root directory (relative to the app) that holds the documentation Markdown. */
const DOCS_DIR = "docs";

/** A single documentation page parsed from `docs/<slug>.md`. */
export type DocPage = {
  /** URL slug — the filename without extension, e.g. `"code-completion"`. */
  slug: string;
  /** Display title (frontmatter `title`, else the first `# heading`, else slug). */
  title: string;
  /** Sidebar group heading (frontmatter `group`), or "" for ungrouped. */
  group: string;
  /** Sort order within the group (frontmatter `order`), default 0. */
  order: number;
  /** Optional one-line description (frontmatter `description`). */
  description: string;
  /** Raw Markdown body with frontmatter stripped. */
  body: string;
  /** Extracted h2/h3 headings for the on-page table of contents. */
  toc: TocEntry[];
};

/** A sidebar group: a heading plus its ordered pages. */
export type DocGroup = {
  name: string;
  pages: DocPage[];
};

/** `docs/settings.json` — currently just the sidebar's group display order. */
export type DocsSettings = {
  /** Group names (frontmatter `group`) in the order they should be shown. */
  groupOrder: string[];
};

const DEFAULT_DOCS_SETTINGS: DocsSettings = { groupOrder: [] };

/**
 * Parses `docs/settings.json`. Tolerant like the rest of the app's config
 * files: invalid JSON, a missing `groupOrder`, or non-string entries fall
 * back to an empty list, in which case groups sort alphabetically after any
 * explicitly-ordered ones (see `sortDocPages`) rather than the load failing.
 */
export function parseDocsSettings(raw: string): DocsSettings {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return DEFAULT_DOCS_SETTINGS;
  }
  const rawOrder =
    typeof parsed === "object" && parsed !== null
      ? (parsed as { groupOrder?: unknown }).groupOrder
      : undefined;
  const groupOrder = Array.isArray(rawOrder)
    ? rawOrder.filter((g): g is string => typeof g === "string")
    : [];
  return { groupOrder };
}

async function loadDocsSettings(): Promise<DocsSettings> {
  let raw: string;
  try {
    raw = await fs.readFile(docsPath("settings.json"), "utf8");
  } catch {
    return DEFAULT_DOCS_SETTINGS;
  }
  return parseDocsSettings(raw);
}

/**
 * Sorts pages so whole groups land in `groupOrder`'s order — decoupled from
 * each page's own `order`, which only breaks ties *within* a group. A group
 * not listed in `groupOrder` (including the ungrouped "") sorts after every
 * listed group, by name. This is what lets `docs/settings.json` reorder
 * groups without renumbering every page's `order`.
 */
export function sortDocPages(pages: DocPage[], groupOrder: string[]): DocPage[] {
  const rank = new Map(groupOrder.map((name, i) => [name, i]));
  const rankOf = (group: string) => rank.get(group) ?? groupOrder.length;
  return [...pages].sort((a, b) => {
    const byGroupRank = rankOf(a.group) - rankOf(b.group);
    if (byGroupRank !== 0) return byGroupRank;
    if (a.group !== b.group) return a.group.localeCompare(b.group);
    return a.order - b.order || a.title.localeCompare(b.title);
  });
}

function docsPath(...segments: string[]): string {
  return path.join(process.cwd(), DOCS_DIR, ...segments);
}

function firstHeading(body: string): string | null {
  const m = body.match(/^#\s+(.+?)\s*$/m);
  return m ? m[1].trim() : null;
}

/**
 * Drops a leading `# heading` (the body's *first* line only — not any `#`
 * further down) once its text has been captured as `title`. The title is now
 * shown separately (see `DocPage`, `docHeadings`'s "h1 is omitted" note), so
 * leaving the same heading duplicated as the body's first line would render
 * it twice.
 */
function stripLeadingHeading(body: string): string {
  const m = body.match(/^#[ \t]+.+?[ \t]*(\n|$)/);
  return m ? body.slice(m[0].length).replace(/^\n+/, "") : body;
}

/** Parses one `docs/<slug>.md` file's raw text into a {@link DocPage}. Exported for testing. */
export function parseDoc(slug: string, raw: string): DocPage {
  const { data, content } = matter(raw);
  const rawBody = content.replace(/^\n+/, "");
  const title =
    (typeof data.title === "string" && data.title.trim()) ||
    firstHeading(rawBody) ||
    slug;
  const body = stripLeadingHeading(rawBody);
  return {
    slug,
    title,
    group: typeof data.group === "string" ? data.group : "",
    order: typeof data.order === "number" ? data.order : 0,
    description: typeof data.description === "string" ? data.description : "",
    body,
    toc: docHeadings(body),
  };
}

/**
 * Every `docs/*.md` file unparsed, with the sidebar's group order and this
 * release's version (app/docs-source.json/route.ts).
 */
export async function loadDocsSource(): Promise<{
  version: string;
  groupOrder: string[];
  pages: { slug: string; raw: string }[];
}> {
  const names = (await fs.readdir(docsPath())).filter((n) => n.toLowerCase().endsWith(".md")).sort();
  const pages = await Promise.all(
    names.map(async (name) => ({
      slug: name.replace(/\.md$/i, ""),
      raw: await fs.readFile(docsPath(name), "utf8"),
    })),
  );
  const { groupOrder } = await loadDocsSettings();
  return { version: process.env.NEXT_PUBLIC_APP_VERSION ?? "", groupOrder, pages };
}

/**
 * Loads every `docs/*.md` page. Missing directory → empty list (so the route
 * degrades to an empty-state rather than crashing). Sorted by group, per
 * `docs/settings.json`'s `groupOrder`, then by each page's own `order`, then
 * title (see `sortDocPages`) — this is also what makes `all[0]` the landing
 * page for the bare `/docs` route: the first page of the first group.
 */
export async function loadDocs(): Promise<DocPage[]> {
  let names: string[];
  try {
    names = await fs.readdir(docsPath());
  } catch {
    return [];
  }

  const pages: DocPage[] = [];
  for (const name of names) {
    if (!name.toLowerCase().endsWith(".md")) continue;
    let raw: string;
    try {
      raw = await fs.readFile(docsPath(name), "utf8");
    } catch {
      continue;
    }
    pages.push(parseDoc(name.replace(/\.md$/i, ""), raw));
  }

  const { groupOrder } = await loadDocsSettings();
  return sortDocPages(pages, groupOrder);
}

/** Loads a single page by slug, or null when it doesn't exist. */
export async function loadDoc(slug: string): Promise<DocPage | null> {
  if (!/^[a-z0-9-]+$/i.test(slug)) return null;
  let raw: string;
  try {
    raw = await fs.readFile(docsPath(`${slug}.md`), "utf8");
  } catch {
    return null;
  }
  return parseDoc(slug, raw);
}

/**
 * Groups pages for the sidebar, preserving the order each group is first seen
 * — since `loadDocs` pre-sorts pages by `docs/settings.json`'s `groupOrder`,
 * that's the intended group order, not just an accident of page order.
 */
export function groupDocs(pages: DocPage[]): DocGroup[] {
  const groups: DocGroup[] = [];
  const byName = new Map<string, DocGroup>();
  for (const page of pages) {
    let group = byName.get(page.group);
    if (!group) {
      group = { name: page.group, pages: [] };
      byName.set(page.group, group);
      groups.push(group);
    }
    group.pages.push(page);
  }
  return groups;
}
