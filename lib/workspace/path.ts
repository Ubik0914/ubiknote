import { ARCHIVE_DIR } from "@/lib/workspace/archive";
import { FONTS_DIR, WALLPAPER_DIR } from "@/lib/workspace/config-dir";
import { MEDIA_DIR } from "@/lib/workspace/media";
import { TEMPLATE_DIR } from "@/lib/workspace/templates";

/**
 * Joins catch-all route segments into a repo-relative path.
 *
 * Catch-all params are only reliably URL-decoded for SSG pages; on dynamic
 * (non-SSG) routes deployed to Vercel, non-ASCII segments arrive still
 * percent-encoded (e.g. Japanese filenames). Decoding here is idempotent for
 * those names since `decodeURIComponent` leaves already-decoded, non-`%XX`
 * text untouched.
 */
export function joinPathSegments(segments: string[]): string {
  return segments
    .map((segment) => {
      try {
        return decodeURIComponent(segment);
      } catch {
        return segment;
      }
    })
    .join("/");
}

/**
 * Normalizes and validates a repo-relative path to prevent path traversal.
 * Rejects absolute paths and any `..` segment. Returns a clean POSIX path.
 */
export function safeRepoPath(input: string): string | null {
  // Decode once; callers pass already-decoded segments joined by "/".
  const path = input.replace(/\\/g, "/").replace(/^\/+/, "");

  const segments = path.split("/");
  for (const segment of segments) {
    if (segment === ".." || segment === ".") return null;
    if (segment.length === 0) return null;
  }
  return segments.join("/");
}

/** True when the path points at a Markdown note. */
export function isMarkdown(path: string): boolean {
  return path.toLowerCase().endsWith(".md");
}

/**
 * Raster/vector image extensions the workspace can attach and display. Kept in sync
 * with the upload route's allowlist (app/api/github/upload) and the file-tree's
 * "show images" toggle. SVG is included but served with a restrictive content
 * type by the asset route, so it renders as an image and never as active markup.
 */
export const IMAGE_EXTENSIONS = [
  ".png",
  ".jpg",
  ".jpeg",
  ".gif",
  ".webp",
  ".avif",
  ".bmp",
  ".svg",
] as const;

/** True when the path points at an image the workspace knows how to embed/display. */
/**
 * Pages, as opposed to notes. A vault may hold one — an exported page, a
 * prototype, something a generator left behind — and this app can show it, in
 * a frame that can do nothing to the app around it (components/html-file-view.tsx).
 */
export const HTML_EXTENSIONS = [".html", ".htm"] as const;

export function isHtml(path: string): boolean {
  const lower = path.toLowerCase();
  return HTML_EXTENSIONS.some((ext) => lower.endsWith(ext));
}

export function isImage(path: string): boolean {
  const lower = path.toLowerCase();
  return IMAGE_EXTENSIONS.some((ext) => lower.endsWith(ext));
}

/** True when the path is a `.meta` file (folder placeholder / metadata doc). */
export function isFolderMarker(path: string): boolean {
  const filename = path.split("/").pop() ?? "";
  return filename === ".meta";
}

/** Alias of {@link isFolderMarker} read at call sites that care about the
 * file's metadata role rather than its empty-folder-placeholder role. */
export const isMeta = isFolderMarker;

/**
 * Directory path that owns a file, e.g. `"a/b/c.md"` -> `"a/b"`. The repo root
 * is the empty string `""`.
 */
export function dirName(path: string): string {
  const slash = path.lastIndexOf("/");
  return slash === -1 ? "" : path.slice(0, slash);
}

/**
 * True when the path must never be deleted via the workspace API.
 * Covers CI/CD config, dependency manifests, lockfiles, dotfiles, and
 * common build/deployment descriptors that an attacker could weaponize.
 */
export function isProtectedPath(path: string): boolean {
  const lower = path.toLowerCase();
  const parts = lower.split("/");
  const filename = parts[parts.length - 1];

  // Hidden directories at the repo root (.github/, .gitlab/, etc.) — with
  // five exceptions, all of them folders the app itself writes into and so
  // has to be able to write: the workspace's archive, its attachments
  // (`.media/`, lib/workspace/media.ts), its templates, the wallpapers a
  // background is chosen from, and the font files added in Settings → Text.
  // The last three are carved out by full prefix rather than by first
  // segment, so they open exactly `.workspace-md/template/`,
  // `.workspace-md/wallpaper/` and `.workspace-md/fonts/` and leave the
  // rest of the config directory — settings, appearance, keybindings — as
  // protected as every other dot-directory.
  // Only the root-dot rule is waived; every check below still runs, so a
  // `deploy.sh`, `.env` or `package.json` stays as protected inside any of
  // them as anywhere else.
  const writableDot =
    parts[0] === ARCHIVE_DIR ||
    parts[0] === MEDIA_DIR ||
    lower.startsWith(`${TEMPLATE_DIR}/`) ||
    lower.startsWith(`${WALLPAPER_DIR}/`) ||
    lower.startsWith(`${FONTS_DIR}/`);
  if (parts[0].startsWith(".") && !writableDot) return true;

  // Dotfiles anywhere in the tree
  if (filename.startsWith(".")) return true;

  // Exact-name matches
  const exactBlocked = new Set(["dockerfile", "makefile", "gemfile", "rakefile", "procfile"]);
  if (exactBlocked.has(filename)) return true;

  // Extension-based blocks
  const ext = filename.includes(".") ? filename.slice(filename.lastIndexOf(".")) : "";
  const blockedExts = new Set([".yml", ".yaml", ".lock", ".toml", ".sh", ".bash"]);
  if (blockedExts.has(ext)) return true;

  // package*.json (package.json, package-lock.json, etc.)
  if (filename.startsWith("package") && filename.endsWith(".json")) return true;

  return false;
}

/** Basename without directory or extension, e.g. "docs/My Note.md" -> "My Note". */
export function baseName(path: string): string {
  const file = path.split("/").pop() ?? path;
  const dot = file.lastIndexOf(".");
  return dot > 0 ? file.slice(0, dot) : file;
}

/**
 * Derives a note filename (without extension) from a note body's first line.
 * Strips leading Markdown markers (heading `#`, list bullets, quote `>`),
 * collapses whitespace, and drops characters that can't live in a path
 * segment. Returns "" when the body has no usable first line — the caller
 * then falls back to prompting for a name.
 */
export function deriveNoteName(body: string): string {
  const firstLine = body
    .split("\n")
    .map((line) => line.trim())
    .find((line) => line.length > 0);
  if (!firstLine) return "";
  return firstLine
    .replace(/^#{1,6}\s+/, "") // ATX heading
    .replace(/^[-*+>]\s+/, "") // bullet / block quote
    .replace(/^\d+[.)]\s+/, "") // ordered list marker
    .replace(/[/\\:*?"<>|]/g, " ") // path/filesystem-unsafe characters
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 100)
    .trim();
}

/**
 * Cleans a proposed attachment filename into a single safe path segment:
 * drops any directory parts, replaces filesystem-unsafe characters with a
 * space, and collapses whitespace. The extension is preserved. Returns "" when
 * nothing usable is left, so the caller can fall back to a generated name.
 */
export function sanitizeAttachmentName(name: string): string {
  const file = name.split(/[/\\]/).pop() ?? name;
  const dot = file.lastIndexOf(".");
  const stem = dot > 0 ? file.slice(0, dot) : file;
  const ext = dot > 0 ? file.slice(dot).toLowerCase() : "";
  const cleanStem = stem
    .replace(/[/\\:*?"<>|]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 100)
    .trim();
  if (!cleanStem) return "";
  return `${cleanStem}${ext}`;
}

/**
 * Returns a filename (not a full path) that doesn't collide with any existing
 * blob in `dir`. `desired` already carries its extension. On a collision the
 * stem gets a numeric suffix — `image.png` → `image 1.png`, `image 2.png`, …
 * matching how the workspace dedupes note names. `existingPaths` is the repo's flat
 * blob list; only entries directly inside `dir` are considered.
 */
export function uniqueAttachmentName(
  dir: string,
  desired: string,
  existingPaths: string[],
): string {
  const dot = desired.lastIndexOf(".");
  const stem = dot > 0 ? desired.slice(0, dot) : desired;
  const ext = dot > 0 ? desired.slice(dot) : "";

  // Basenames already taken directly inside `dir` (case-insensitive).
  const taken = new Set<string>();
  const prefix = dir ? `${dir}/` : "";
  for (const p of existingPaths) {
    if (!p.toLowerCase().startsWith(prefix.toLowerCase())) continue;
    const rest = p.slice(prefix.length);
    if (rest.includes("/")) continue; // deeper than `dir`
    taken.add(rest.toLowerCase());
  }

  let candidate = `${stem}${ext}`;
  let n = 1;
  while (taken.has(candidate.toLowerCase())) {
    candidate = `${stem} ${n}${ext}`;
    n += 1;
  }
  return candidate;
}
