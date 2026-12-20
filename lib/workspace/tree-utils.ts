// Pure helpers for working with the workspace file tree — extracted from
// components/file-tree.tsx (#168) so they can be unit-tested and reused
// without pulling in the React component. No DOM, no hooks.

import type { TreeNode } from "@/lib/workspace/tree";
import { noteHref } from "@/lib/workspace/workspace-ref";

export function isClaudeMd(name: string): boolean {
  return /^claude\.md$/i.test(name);
}

/**
 * Filter the tree for display: hide dot-directories unless `showDotDirs`, hide
 * `CLAUDE.md` unless `showClaudeMd`, keep Markdown files, and keep image files
 * only when `showImages`. A folder is kept when it still has visible contents,
 * or when it carries a `.meta` marker (empty folders are represented solely by
 * that marker, so dropping them would hide freshly-created folders).
 */
export function filterNodes(
  nodes: TreeNode[],
  showDotDirs: boolean,
  showClaudeMd: boolean,
  showImages = false,
  showHtml = true,
): TreeNode[] {
  const result: TreeNode[] = [];
  for (const node of nodes) {
    if (!showDotDirs && node.name.startsWith(".")) continue;
    if (node.type === "file") {
      if (!showClaudeMd && isClaudeMd(node.name)) continue;
      if (node.isMarkdown || node.isCanvas) result.push(node);
      else if (showImages && node.isImage) result.push(node);
      // Shown by default, unlike images: the app never creates an `.html`
      // file, so one in a vault is there because somebody put it there.
      else if (showHtml && node.isHtml) result.push(node);
    } else {
      const filtered = filterNodes(
        node.children,
        showDotDirs,
        showClaudeMd,
        showImages,
        showHtml,
      );
      if (filtered.length > 0 || node.hasMeta)
        result.push({ ...node, children: filtered });
    }
  }
  return result;
}

export function collectFiles(node: TreeNode): TreeNode[] {
  if (node.type === "file") return [node];
  return node.children.flatMap(collectFiles);
}

/** Every directory path in the tree — used to expand all folders at once. */
export function collectDirPaths(nodes: TreeNode[]): string[] {
  const out: string[] = [];
  for (const node of nodes) {
    if (node.type === "dir") {
      out.push(node.path);
      out.push(...collectDirPaths(node.children));
    }
  }
  return out;
}

/**
 * Ancestor directory paths of a note path, e.g. "a/b/n.md" → ["a", "a/b"].
 * Used to auto-expand the folders leading to the active note.
 */
export function ancestorDirs(notePath?: string): string[] {
  if (!notePath) return [];
  const parts = notePath.split("/");
  parts.pop(); // drop the filename
  const dirs: string[] = [];
  let cur = "";
  for (const part of parts) {
    cur = cur ? `${cur}/${part}` : part;
    dirs.push(cur);
  }
  return dirs;
}

export function buildNoteHref(owner: string, repo: string, path: string): string {
  return noteHref(owner, repo, path);
}

/**
 * Every row path in the order `TreeItem` renders them — depth-first, only
 * descending into a directory that's in `openDirs`. Shift-click range
 * selection walks this list, so a collapsed folder's hidden children never
 * get swept into a range spanning past it.
 */
export function flattenVisiblePaths(
  nodes: TreeNode[],
  openDirs: ReadonlySet<string>,
): string[] {
  const out: string[] = [];
  const walk = (list: TreeNode[]) => {
    for (const node of list) {
      out.push(node.path);
      if (node.type === "dir" && openDirs.has(node.path)) walk(node.children);
    }
  };
  walk(nodes);
  return out;
}

/**
 * The folder at `path` and every folder under it, so one click can open a
 * whole branch. Empty when `path` is not in `nodes` or is not a folder —
 * a file has nothing to expand.
 */
export function subtreeDirs(nodes: TreeNode[], path: string): string[] {
  const out: string[] = [];
  const collect = (node: TreeNode) => {
    if (node.type !== "dir") return;
    out.push(node.path);
    for (const child of node.children) collect(child);
  };
  const find = (list: TreeNode[]): boolean => {
    for (const node of list) {
      if (node.path === path) {
        collect(node);
        return true;
      }
      if (node.type === "dir" && find(node.children)) return true;
    }
    return false;
  };
  find(nodes);
  return out;
}

/**
 * `paths` with any entry dropped that sits inside another entry of the same
 * set. Bulk delete/move act on a folder as one unit (`delete-dir`/`move-dir`),
 * which already covers everything under it — including a file or subfolder
 * that happens to be selected too, so operating on both would be redundant
 * (and, for delete, race the folder op to remove the same path twice).
 */
export function topLevelSelection(paths: readonly string[]): string[] {
  const sorted = [...paths].sort((a, b) => a.length - b.length);
  const kept: string[] = [];
  outer: for (const p of sorted) {
    for (const k of kept) {
      if (p === k || p.startsWith(`${k}/`)) continue outer;
    }
    kept.push(p);
  }
  return kept;
}

/**
 * Why a folder can't receive a particular item:
 * - `current` — the item is already in it, so the move would do nothing.
 * - `own-subtree` — a folder can't be moved inside itself.
 */
export type MoveBlocked = "current" | "own-subtree";

export type MoveDestination = { path: string; blocked?: MoveBlocked };

/**
 * Every folder a single item could be moved to — the workspace root first,
 * then each folder in the tree — with the ones that can't take it marked
 * rather than removed. A destination picker that silently omits the folder you
 * are searching for leaves you wondering whether you mistyped it; one that
 * shows it greyed out with a reason answers the question.
 */
export function moveDestinations(
  itemPath: string,
  isDir: boolean,
  nodes: TreeNode[],
): MoveDestination[] {
  const slash = itemPath.lastIndexOf("/");
  const currentDir = slash === -1 ? "" : itemPath.slice(0, slash);
  const all = ["", ...collectDirPaths(nodes).sort((a, b) => a.localeCompare(b))];
  return all.map((path) => {
    if (isDir && (path === itemPath || path.startsWith(`${itemPath}/`))) {
      return { path, blocked: "own-subtree" as const };
    }
    if (path === currentDir) return { path, blocked: "current" as const };
    return { path };
  });
}
