/**
 * A photograph behind the whole app, and the veil that keeps text on it
 * readable.
 *
 * The picture comes from the vault rather than from a URL or from this
 * device's storage. That is the same answer the rest of the workspace gives:
 * what is in the repository is what every device sees, so the background
 * follows the vault to a phone without being uploaded twice, and it is still
 * there in a year because it is a file someone committed.
 *
 * It lives in `.workspace-md/wallpaper/`, not among the notes' attachments. A
 * wallpaper is not something a note refers to: putting it in `attachments/`
 * would leave it in the file list, in the image picker and in every search for
 * a picture, for ever, because one screen chose it once. The config directory
 * is where the workspace keeps its own things, and it is hidden from the tree
 * already.
 *
 * And it is stored as WebP. A wallpaper is the largest file this app ever
 * writes and the one whose exact pixels matter least — it is going behind a
 * veil — so it is converted on the way in rather than committing a 12MB
 * photograph to somebody's notes repository.
 *
 * The veil is not decoration. The app's panels are glass (globals.css) and its
 * note surface is transparent down to the page, which is exactly why a picture
 * works here at all — and exactly why a picture alone would leave small text
 * sitting on somebody's holiday. The veil is the page's own background colour
 * laid over the photo at a chosen strength, so it follows light and dark
 * without a second setting, and at 100% the photo is simply gone.
 */

import {
  BACKGROUND_VEIL_DEFAULT,
  BACKGROUND_VEIL_MAX,
  BACKGROUND_VEIL_MIN,
} from "@/lib/axisnote/settings-schema";
import { WALLPAPER_DIR } from "@/lib/workspace/config-dir";
import type { TreeNode } from "@/lib/workspace/tree";

export { WALLPAPER_DIR };

/**
 * The longest edge a stored wallpaper keeps, in pixels.
 *
 * Wide enough for a retina laptop at full screen, which is as large as this
 * ever gets drawn, and far below what a phone camera hands over. Going bigger
 * costs repository and download for pixels the `cover` crop throws away.
 */
export const WALLPAPER_MAX_EDGE = 2560;
/** WebP quality. Above this the file grows fast; below it, banding shows. */
export const WALLPAPER_QUALITY = 0.82;

/**
 * The repo path a stored setting means.
 *
 * A bare name is a file in the wallpaper folder, which is what the picker
 * writes. Anything with a slash in it is taken as the path it already is —
 * that keeps a setting written before this folder existed working, and leaves
 * the door open for someone who edits settings.json by hand.
 */
export function wallpaperPath(name: string): string {
  if (!name) return "";
  return name.includes("/") ? name : `${WALLPAPER_DIR}/${name}`;
}

/** The wallpapers in the vault, by file name, in the order a picker lists them. */
export function wallpaperNames(nodes: readonly TreeNode[]): string[] {
  const prefix = `${WALLPAPER_DIR}/`;
  const out: string[] = [];
  const walk = (list: readonly TreeNode[]) => {
    for (const node of list) {
      if (node.type === "dir") walk(node.children ?? []);
      else if (node.isImage && node.path.startsWith(prefix)) {
        // Only the folder itself, not anything nested under it.
        const rest = node.path.slice(prefix.length);
        if (!rest.includes("/")) out.push(rest);
      }
    }
  };
  walk(nodes);
  return out.sort((a, b) => a.localeCompare(b));
}

/**
 * A name for a wallpaper made from the file that was picked.
 *
 * The original name is kept, so the folder stays readable by whoever opens the
 * repository, but trimmed to what a repo path should hold: no directories, no
 * characters that would need escaping, and always `.webp`, because that is
 * what is written whatever came in. `taken` is the folder's current contents —
 * the upload refuses to overwrite, so the name has to be free before it is
 * sent, not after.
 */
export function wallpaperFileName(original: string, taken: readonly string[]): string {
  const base =
    (original.split(/[\\/]/).pop() ?? "")
      .replace(/\.[^.]*$/, "")
      .replace(/[^\p{L}\p{N}._-]+/gu, "-")
      .replace(/^[-.]+|[-.]+$/g, "")
      .slice(0, 48) || "wallpaper";
  const used = new Set(taken);
  let name = `${base}.webp`;
  for (let i = 2; used.has(name); i++) name = `${base}-${i}.webp`;
  return name;
}

/**
 * The size to draw a picked image at, fitting inside `maxEdge` without
 * stretching anything that is already smaller.
 */
export function fitWithin(
  width: number,
  height: number,
  maxEdge: number,
): { width: number; height: number } {
  const longest = Math.max(width, height);
  if (!Number.isFinite(longest) || longest <= 0) return { width: 0, height: 0 };
  if (longest <= maxEdge) return { width: Math.round(width), height: Math.round(height) };
  const scale = maxEdge / longest;
  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
  };
}

export function clampVeil(percent: number): number {
  if (!Number.isFinite(percent)) return BACKGROUND_VEIL_DEFAULT;
  return Math.min(
    BACKGROUND_VEIL_MAX,
    Math.max(BACKGROUND_VEIL_MIN, Math.round(percent)),
  );
}

/**
 * The veil, as a colour.
 *
 * `--background` rather than a literal: it is the page's own colour in this
 * theme and on this side of light/dark, so the veil cannot clash with the app
 * it is veiling, and switching to dark mode needs nothing here.
 */
export function veilColor(percent: number): string {
  const veil = clampVeil(percent);
  if (veil <= 0) return "transparent";
  if (veil >= 100) return "var(--background)";
  return `color-mix(in srgb, var(--background) ${veil}%, transparent)`;
}

/**
 * The CSS `background-image` value for a photo, or `none`.
 *
 * The URL is quoted and its quotes and backslashes escaped. It is built by the
 * app rather than typed, but it is built from a *file name someone chose*, and
 * a name holding a quote would otherwise end the value early and leave the
 * rest of it to be read as CSS.
 */
export function photoLayer(url: string | null): string {
  if (!url) return "none";
  return `url("${url.replace(/[\\"]/g, (c) => `\\${c}`)}")`;
}
