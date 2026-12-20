// Where each kind of new note is filed.
//
// Four kinds, because they want different homes: an ordinary note usually
// belongs beside whatever you were reading, a clipped page and a quick capture
// usually belong in one collecting folder, and an archived note belongs out of
// the way. Each is a setting (Settings → Files); the defaults are what the app
// did before any of them existed.
//
// An empty setting means "wherever you are" — the folder of the note on screen,
// or the workspace root when none is open. That is the historical behaviour for a
// new note, and keeping it expressible matters: a fixed folder is a preference,
// not an improvement.

import { MEDIA_DIR } from "@/lib/workspace/media";
import { ARCHIVE_DIR } from "@/lib/workspace/archive";
import { safeRepoPath } from "@/lib/workspace/path";
import type { TreeNode } from "@/lib/workspace/tree";

export type NoteFolders = {
  /** Ordinary new note (the + button, the file tree's new-note action). */
  note: string;
  /** A page imported from a URL. */
  import: string;
  /** Where archiving moves a note. Never empty — it has to go somewhere. */
  archive: string;
  /** Quick capture (⌘N): the timestamped note that skips the name prompt. */
  capture: string;
  /**
   * Attachments — images, audio, video, PDFs — pasted, dropped or picked
   * while editing. `.media/` by default (lib/workspace/media.ts): one place
   * for all of them, hidden from the tree like the app's other folders.
   * Empty means beside the note they were put in.
   */
  attachment: string;
};

export const DEFAULT_FOLDERS: NoteFolders = {
  note: "",
  import: "",
  archive: ARCHIVE_DIR,
  capture: "Inbox",
  attachment: MEDIA_DIR,
};

/**
 * Clean a folder setting, or fall back when it is unusable.
 *
 * Two things are refused. Path traversal, obviously. And a root-level
 * dot-directory other than `.archive`: the workspace's write policy
 * (`isProtectedPath`) refuses writes under those, carving out `.archive` **by
 * exact name**, so a setting naming `.github` or `.old` would only produce
 * notes the server rejects — and if it did work, a settings file could quietly
 * widen where the app is allowed to write. The carve-out stays exactly as
 * narrow as it is; this is the setting bending to it, not the reverse.
 */
export function normalizeFolder(raw: unknown, fallback: string): string {
  if (typeof raw !== "string") return fallback;
  const trimmed = raw.trim().replace(/^\/+|\/+$/g, "");
  if (trimmed === "") return "";
  const safe = safeRepoPath(trimmed);
  if (safe === null) return fallback;
  const first = safe.split("/")[0];
  if (first.startsWith(".") && first !== ARCHIVE_DIR && first !== MEDIA_DIR) return fallback;
  return safe;
}

/**
 * The folder a new note of this kind goes in: the setting when there is one,
 * otherwise where you already are.
 */
export function resolveFolder(setting: string, currentDir: string): string {
  return setting || currentDir;
}

/**
 * Every folder in the tree, depth-first, as full paths — the suggestions
 * offered beside a folder setting. Typing is still free: these are the folders
 * that already exist, not the only ones allowed, since naming a folder that
 * isn't there yet is a perfectly good way to create it.
 */
export function folderPaths(nodes: TreeNode[]): string[] {
  const out: string[] = [];
  const walk = (list: TreeNode[]) => {
    for (const node of list) {
      if (node.type !== "dir") continue;
      out.push(node.path);
      walk(node.children);
    }
  };
  walk(nodes);
  return out.sort((a, b) => a.localeCompare(b));
}
