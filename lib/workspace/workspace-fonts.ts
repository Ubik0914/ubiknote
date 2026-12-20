// Font files a workspace keeps for itself: added in Settings → Text, kept in
// `.workspace-md/fonts/`, and offered in the font picker beside the catalog's
// (lib/workspace/font-catalog.ts). A choice of one is stored as
// `file:<name>`, so it travels with the workspace like any other setting.
//
// The browser is told about each file with an @font-face rule, written by
// workspaceFontsCss into one <style> element once the files' addresses are
// known (components/workspace-shell.tsx). Pure functions here: no DOM, no
// network.

import { FONTS_DIR } from "@/lib/workspace/config-dir";
import type { TreeNode } from "@/lib/workspace/tree";

export { FONTS_DIR };

/** The font formats a workspace may keep, with what they are served as. */
const FONT_TYPES: Record<string, { mime: string; format: string }> = {
  ".ttf": { mime: "font/ttf", format: "truetype" },
  ".otf": { mime: "font/otf", format: "opentype" },
  ".woff": { mime: "font/woff", format: "woff" },
  ".woff2": { mime: "font/woff2", format: "woff2" },
};

/** For a file picker's `accept`. */
export const FONT_FILE_EXTENSIONS = Object.keys(FONT_TYPES);

/** The same cap as any other upload (app/api/github/upload/route.ts). */
export const MAX_FONT_BYTES = 10 * 1024 * 1024;

const VALUE_PREFIX = "file:";
const NAME_RE = /^[\p{L}\p{N}._-]+\.(?:ttf|otf|woff2?)$/iu;

function extensionOf(name: string): string {
  const file = name.split("/").pop() ?? name;
  const dot = file.lastIndexOf(".");
  return dot > 0 ? file.slice(dot).toLowerCase() : "";
}

/** Whether a repository path is a font file in the fonts folder (not below it). */
export function isWorkspaceFontPath(path: string): boolean {
  const prefix = `${FONTS_DIR}/`;
  if (!path.startsWith(prefix)) return false;
  const rest = path.slice(prefix.length);
  return !rest.includes("/") && NAME_RE.test(rest);
}

/** The content type a font file is served with, or null for anything else. */
export function fontMime(path: string): string | null {
  return FONT_TYPES[extensionOf(path)]?.mime ?? null;
}

/**
 * Whether the first bytes are a font of the kind the extension names. TrueType
 * and OpenType share a container and either signature is taken for either
 * extension, since files are named loosely; WOFF and WOFF2 have one each.
 */
export function fontBytesMatch(bytes: Uint8Array, name: string): boolean {
  if (bytes.length < 4) return false;
  const tag = String.fromCharCode(bytes[0], bytes[1], bytes[2], bytes[3]);
  const sfnt = (bytes[0] === 0 && bytes[1] === 1 && bytes[2] === 0 && bytes[3] === 0) || tag === "OTTO" || tag === "true";
  switch (extensionOf(name)) {
    case ".ttf":
    case ".otf":
      return sfnt;
    case ".woff":
      return tag === "wOFF";
    case ".woff2":
      return tag === "wOF2";
    default:
      return false;
  }
}

/** The font files in the workspace, by file name, sorted. */
export function workspaceFontNames(nodes: readonly TreeNode[]): string[] {
  const out: string[] = [];
  const walk = (list: readonly TreeNode[]) => {
    for (const node of list) {
      if (node.type === "dir") walk(node.children ?? []);
      else if (isWorkspaceFontPath(node.path)) out.push(node.path.slice(FONTS_DIR.length + 1));
    }
  };
  walk(nodes);
  return out.sort((a, b) => a.localeCompare(b));
}

/**
 * A name for an added font, from the picked file's: no folders, only
 * characters a repository path can hold as they are, its extension kept (and
 * lowercased), and numbered when `taken` already has it — the upload refuses
 * to overwrite.
 */
export function fontFileName(original: string, taken: readonly string[]): string | null {
  const ext = extensionOf(original);
  if (!FONT_TYPES[ext]) return null;
  const base =
    (original.split(/[\\/]/).pop() ?? "")
      .replace(/\.[^.]*$/, "")
      .replace(/[^\p{L}\p{N}._-]+/gu, "-")
      .replace(/^[-.]+|[-.]+$/g, "")
      .slice(0, 48) || "font";
  const used = new Set(taken.map((t) => t.toLowerCase()));
  let name = `${base}${ext}`;
  for (let i = 2; used.has(name.toLowerCase()); i++) name = `${base}-${i}${ext}`;
  return name;
}

/** The settings value that chooses a workspace font file. */
export function workspaceFontValue(name: string): string {
  return `${VALUE_PREFIX}${name}`;
}

/** The file a settings value names, or null when it is not a workspace font. */
export function workspaceFontName(value: string): string | null {
  if (!value.startsWith(VALUE_PREFIX)) return null;
  const name = value.slice(VALUE_PREFIX.length);
  return NAME_RE.test(name) ? name : null;
}

/** The family the @font-face rule names a file under. */
function familyOf(name: string): string {
  return `wsd-file-${name}`;
}

/** A CSS-safe identifier for a class name built from a value. */
function cssIdent(s: string): string {
  return s.replace(/[^\w\u0080-\uffff-]/g, (c) => `\\${c}`);
}

/** The font-family list for a workspace font: it, then the default stack while it loads. */
export function workspaceFontStack(name: string): string {
  return `"${familyOf(name)}", var(--wsd-stack-system)`;
}

/**
 * The stylesheet for the workspace's font files: an @font-face per file at
 * its address, and the three classes that switch each on — the same classes
 * the catalog's fonts have, so applying one is no different.
 */
export function workspaceFontsCss(files: readonly { name: string; url: string }[]): string {
  return files
    .map(({ name, url }) => {
      const format = FONT_TYPES[extensionOf(name)]?.format ?? "truetype";
      const value = cssIdent(workspaceFontValue(name));
      const stack = workspaceFontStack(name);
      return (
        `@font-face{font-family:"${familyOf(name)}";src:url("${url.replace(/"/g, "%22")}") format("${format}");font-display:swap;}` +
        `.wsd-font-${value}{--wsd-note-font:${stack};}` +
        `.wsd-ui-${value}{--wsd-ui-font:${stack};}` +
        `.wsd-code-${value}{--wsd-code-font:${stack};}`
      );
    })
    .join("");
}
