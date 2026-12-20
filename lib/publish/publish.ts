// Publishing notes as public web pages (#867) — the part with no I/O.
//
// What is published is decided by rules the workspace keeps: single notes and
// whole folders. A published note is copied, at publish time and again every
// time it is saved, into a store the public page reads (publish-store.ts). The
// public page never reads the repository: it needs no token, and a note that
// is not published cannot be reached from it, whatever its address.
//
// On the page itself, a link to a note that is not published is plain text,
// and an image is shown only when it was copied along with the note.

import { transformWikiSyntax } from "@/lib/markdown/transform";
import { resolveAssetTarget, resolveNoteTarget } from "@/lib/workspace/resolve";
import { isImage } from "@/lib/workspace/path";

export type PublishConfig = {
  /** Notes published one by one, by path. */
  notes: string[];
  /** Folders whose notes (at any depth) are all published. */
  folders: string[];
  /** Let search engines index the pages. Off: every page says noindex. */
  indexable: boolean;
  /** The branch pages are copied from. */
  branch: string;
};

export const EMPTY_CONFIG: PublishConfig = { notes: [], folders: [], indexable: false, branch: "" };

/** At most this many pages per workspace, and this many bytes per image. */
export const MAX_PAGES = 1000;
export const MAX_ASSET_BYTES = 1024 * 1024;

export function isMarkdownPath(path: string): boolean {
  return /\.(md|markdown)$/i.test(path);
}

function hidden(path: string): boolean {
  return path.split("/").some((seg) => seg.startsWith("."));
}

/** Whether the rules publish this note. Dot-folders never are. */
export function isCovered(config: PublishConfig, path: string): boolean {
  if (!isMarkdownPath(path) || hidden(path)) return false;
  if (config.notes.includes(path)) return true;
  return config.folders.some((f) => f === "" || path.startsWith(`${f}/`));
}

/** The notes in `paths` the rules publish, sorted, at most MAX_PAGES. */
export function coveredPaths(config: PublishConfig, paths: readonly string[]): string[] {
  return paths.filter((p) => isCovered(config, p)).sort().slice(0, MAX_PAGES);
}

/** A rules change: a note or folder turned on or off. */
export function applyRule(
  config: PublishConfig,
  kind: "note" | "folder",
  path: string,
  on: boolean,
): PublishConfig {
  const key = kind === "note" ? "notes" : "folders";
  const list = config[key].filter((p) => p !== path);
  if (on) list.push(path);
  list.sort();
  return { ...config, [key]: list };
}

function encodePath(path: string): string {
  return path
    .split("/")
    .map((seg) => encodeURIComponent(seg))
    .join("/");
}

/** The public address of a published note: its path without `.md`. */
export function publicHref(owner: string, repo: string, path: string): string {
  return `/p/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/${encodePath(path.replace(/\.(md|markdown)$/i, ""))}`;
}

/** The public address of the list of a workspace's published notes. */
export function publicIndexHref(owner: string, repo: string): string {
  return `/p/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}`;
}

/** Where a copied image is served from. */
export function publicAssetHref(owner: string, repo: string, path: string): string {
  return `/api/publish/asset?owner=${encodeURIComponent(owner)}&repo=${encodeURIComponent(repo)}&path=${encodeURIComponent(path)}`;
}

/** The path a public address names, as the note path to look up (`.md` added). */
export function pathFromSegments(segments: readonly string[]): string {
  return `${segments.map((s) => decodeURIComponent(s)).join("/")}.md`;
}

const WIKI_EMBED_RE = /!\[\[([^\]]+?)\]\]/g;
const MD_IMAGE_RE = /!\[([^\]]*)\]\(\s*<?([^)\s>]+)>?(?:\s+"[^"]*")?\s*\)/g;
const FENCE_RE = /^\s*(```|~~~)/;

/** Lines outside fenced code, with a function to rewrite each. */
function mapProse(markdown: string, fn: (line: string) => string): string {
  let inFence = false;
  return markdown
    .split("\n")
    .map((line) => {
      if (FENCE_RE.test(line)) {
        inFence = !inFence;
        return line;
      }
      return inFence ? line : fn(line);
    })
    .join("\n");
}

function dirOf(path: string): string {
  const i = path.lastIndexOf("/");
  return i < 0 ? "" : path.slice(0, i);
}

/** A Markdown image's target, relative to the note, as a repository path. */
function relativeTarget(notePath: string, target: string): string | null {
  if (/^[a-z][a-z0-9+.-]*:/i.test(target) || target.startsWith("//") || target.startsWith("#")) return null;
  let raw: string;
  try {
    raw = decodeURIComponent(target.split("#")[0].split("?")[0]);
  } catch {
    return null;
  }
  const parts = (raw.startsWith("/") ? raw.slice(1) : `${dirOf(notePath)}/${raw}`).split("/");
  const out: string[] = [];
  for (const p of parts) {
    if (!p || p === ".") continue;
    if (p === "..") {
      if (!out.length) return null;
      out.pop();
    } else out.push(p);
  }
  return out.join("/");
}

/** The repository images a note shows, to copy along with it. */
export function assetRefs(notePath: string, markdown: string, allPaths: readonly string[]): string[] {
  const found = new Set<string>();
  mapProse(markdown.replace(/^---\r?\n[\s\S]*?\r?\n---[ \t]*(?:\r?\n|$)/, ""), (line) => {
    for (const m of line.matchAll(WIKI_EMBED_RE)) {
      const target = m[1].split("|")[0].trim();
      const hit = resolveAssetTarget(target, allPaths);
      if (hit && isImage(hit)) found.add(hit);
    }
    for (const m of line.matchAll(MD_IMAGE_RE)) {
      const hit = relativeTarget(notePath, m[2]);
      if (hit && isImage(hit) && allPaths.includes(hit)) found.add(hit);
    }
    return line;
  });
  return [...found].sort();
}

export type PublicContext = {
  owner: string;
  repo: string;
  path: string;
  /** Published notes, by path: the only notes a link may go to. */
  pages: readonly string[];
  /** Copied images, by path: the only images shown. */
  assets: readonly string[];
};

/**
 * A note's Markdown as its public page shows it: wiki links to published
 * notes go to their pages, every other wiki link is plain text, embedded
 * notes become links, and images point at their copies or drop to alt text.
 */
export function publicMarkdown(markdown: string, ctx: PublicContext): string {
  // `![[Note]]` draws the other note inside this one in the app; here it is
  // a link to it (when published) — the public page reads no other note.
  let out = mapProse(markdown, (line) =>
    line.replace(WIKI_EMBED_RE, (whole, inner: string) => {
      const target = inner.split("|")[0].trim();
      const asset = resolveAssetTarget(target, ctx.assets);
      if (asset) return whole;
      const note = resolveNoteTarget(target.split("#")[0], ctx.pages);
      return note ? `[[${inner}]]` : "";
    }),
  );
  // Standard Markdown images pointing into the repository: at their copy, or
  // their alt text.
  out = mapProse(out, (line) =>
    line.replace(MD_IMAGE_RE, (whole, alt: string, target: string) => {
      const hit = relativeTarget(ctx.path, target);
      if (hit === null) return whole;
      return ctx.assets.includes(hit) ? `![${alt}](${publicAssetHref(ctx.owner, ctx.repo, hit)})` : alt;
    }),
  );
  // Wiki syntax against published notes and copied images only: anything
  // else does not resolve, and an unresolved target is written as plain text.
  out = transformWikiSyntax(out, {
    owner: ctx.owner,
    repo: ctx.repo,
    ref: "",
    allPaths: [...ctx.pages, ...ctx.assets],
  });
  const notePrefix = `/workspace/note/${encodeURIComponent(ctx.owner)}/${encodeURIComponent(ctx.repo)}/`;
  return out
    .split(notePrefix)
    .join(`${publicIndexHref(ctx.owner, ctx.repo)}/`)
    .replace(/\/api\/github\/asset\?([^)\s"]+)/g, (whole, query: string) => {
      const path = new URLSearchParams(query.replace(/&amp;/g, "&")).get("path");
      return path && ctx.assets.includes(path) ? publicAssetHref(ctx.owner, ctx.repo, path) : whole;
    })
    .replace(/(\/p\/[^)\s"#>]*?)\.(?:md|markdown)(?=[)#\s">])/gi, "$1");
}

/** The page's title: the note's name, as the app titles it. */
export function pageTitle(path: string): string {
  return path.split("/").pop()!.replace(/\.(md|markdown)$/i, "");
}

/** A short plain-text description for the page's metadata. */
export function pageDescription(markdown: string): string {
  return markdown
    .replace(/^---\r?\n[\s\S]*?\r?\n---[ \t]*(?:\r?\n|$)/, "")
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/!\[[^\]]*\]\([^)]*\)|!\[\[[^\]]*\]\]/g, " ")
    .replace(/\[\[([^\]|]+)(?:\|([^\]]+))?\]\]/g, (_m, a: string, b?: string) => b ?? a)
    .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/^#+\s.*$/m, "")
    .replace(/[#>*_`~|-]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 160);
}
