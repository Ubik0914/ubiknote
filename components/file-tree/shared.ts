"use client";

import { usePathname } from "next/navigation";
import { createContext, useContext } from "react";
import type { FolderIconStyle } from "@/lib/workspace/settings-types";
import { useToast } from "@/components/toast";
import {
  HandledOperationError,
  type OperationOptions,
  type PerformOperation,
} from "@/components/workspace-operations";
import { isConflict, type BatchResult, type RenameResult } from "@/lib/workspace/file-api";
import { type LongPressMenu } from "@/components/use-long-press-menu";
import type { TreeNode } from "@/lib/workspace/tree";
import { notePathFromHref } from "@/lib/workspace/workspace-ref";

// ─── types ───────────────────────────────────────────────────────────────────

export type ContextMenuState = { node: TreeNode } | null;
export type ConfirmState = {
  title: string;
  message: string;
  /** Destructive-action button label; defaults to "Delete". */
  confirmLabel?: string;
  onConfirm: () => void;
} | null;

// ─── operation orchestration ───────────────────────────────────────────────

// Runs a batch operation that may hit a 409 (the destination already
// exists): asks the user to confirm an explicit overwrite and re-runs the
// same operation with overwrite enabled, instead of clobbering silently.
export function runWithOverwriteConfirm(
  performOperation: PerformOperation,
  setConfirm: (c: ConfirmState) => void,
  opMessage: string,
  run: (overwrite: boolean) => Promise<unknown>,
  conflict: { title: string; message: string },
  opts: OperationOptions,
) {
  performOperation(
    opMessage,
    async () => {
      try {
        await run(false);
      } catch (err) {
        if (!isConflict(err)) throw err;
        setConfirm({
          title: conflict.title,
          message: conflict.message,
          confirmLabel: "Overwrite",
          onConfirm: () => {
            setConfirm(null);
            performOperation(
              opMessage,
              async () => {
                await run(true);
              },
              opts,
            );
          },
        });
        throw new HandledOperationError();
      }
    },
    opts,
  );
}

export function notifyLinkUpdates(
  toastCtx: ReturnType<typeof useToast>,
  res: RenameResult | undefined,
): void {
  const count = res?.updatedLinks ?? 0;
  if (count === 0) return;
  toastCtx?.toast(
    "info",
    count === 1
      ? "Updated wiki links in 1 note"
      : `Updated wiki links in ${count} notes`,
  );
}

// Folder operations skip protected files (CI config, dotfiles, …) instead of
// touching them; tell the user so a leftover folder isn't a mystery.
export function notifySkippedPaths(
  toastCtx: ReturnType<typeof useToast>,
  res: BatchResult | undefined,
): void {
  const count = res?.skipped?.length ?? 0;
  if (count === 0) return;
  toastCtx?.toast(
    "info",
    count === 1
      ? "1 protected file was left in place"
      : `${count} protected files were left in place`,
  );
}

// Pure tree helpers (isClaudeMd, filterNodes, collectFiles, collectDirPaths,
// ancestorDirs, buildNoteHref) live in lib/workspace/tree-utils.ts; the network
// wrappers (apiDelete, apiBatch, …) live in lib/workspace/file-api.ts.

// True when a drag carries OS files (a desktop drag-in) rather than a tree row
// being moved internally. Internal row drags set no "Files" type.
export function isFileDrag(e: React.DragEvent): boolean {
  const types = e.dataTransfer?.types;
  return types ? Array.from(types).includes("Files") : false;
}

// The long-press quick menu only has a path (from the touch gesture), not the
// full node the actions menu needs — this walks the tree to find it.
export function findNodeByPath(nodes: TreeNode[], path: string): TreeNode | null {
  for (const node of nodes) {
    if (node.path === path) return node;
    if (node.type === "dir") {
      const found = findNodeByPath(node.children, path);
      if (found) return found;
    }
  }
  return null;
}

// Every blob path in the tree (notes and images alike), so a dropped file can
// be given a name that doesn't collide with anything already committed.
export function flattenFilePaths(nodes: TreeNode[]): string[] {
  const out: string[] = [];
  const walk = (ns: TreeNode[]) => {
    for (const n of ns) {
      if (n.type === "file") out.push(n.path);
      else walk(n.children);
    }
  };
  walk(nodes);
  return out;
}

export function useActiveNotePath(owner: string, repo: string): string | undefined {
  const pathname = usePathname();
  // Built from the workspace's own identity, so this recognises the local
  // workspace's /local/note/... as readily as /workspace/note/o/r/... —
  // hardcoding one shape left the local workspace with no active note, and so
  // no active folder. It also still recognises the pre-move shape, which old
  // links are served on.
  return notePathFromHref(owner, repo, pathname) ?? undefined;
}

// ─── context ─────────────────────────────────────────────────────────────────

export type Ctx = {
  owner: string;
  repo: string;
  gitRef: string;
  activePath?: string;
  draggedPath: string | null;
  dropTargetPath: string | null;
  setDraggedPath: (p: string | null) => void;
  setDraggedIsDir: (isDir: boolean) => void;
  setDropTargetPath: (p: string | null) => void;
  handleDrop: (targetFolderPath: string) => void;
  isValidDropTarget: (targetFolderPath: string) => boolean;
  /** Press and hold a row to open its actions menu. See use-long-press-menu.ts. */
  longPress: LongPressMenu;
  /** Folder path an external OS-file drag is hovering ("" = tree root). */
  externalDropTarget: string | null;
  setExternalDropTarget: (p: string | null) => void;
  /** Commit files dropped from the OS into `targetFolderPath` ("" = root). */
  handleExternalDrop: (
    targetFolderPath: string,
    files: FileList | File[],
  ) => void;
  openContextMenu: (node: TreeNode) => void;
  handleContextAction: (action: string, node: TreeNode) => void;
  /** Path of the note row currently swiped open (revealing its delete button), or null. */
  swipeOpenPath: string | null;
  setSwipeOpenPath: (path: string | null) => void;
  renamingPath: string | null;
  renameValue: string;
  setRenameValue: (v: string) => void;
  submitRename: (node: TreeNode) => void;
  cancelRename: () => void;
  onNavigate?: () => void;
  openDirs: Set<string>;
  setDirOpen: (path: string, open: boolean) => void;
  /** Opens a folder and every folder under it (⌘/Ctrl-click). */
  expandSubtree: (path: string) => void;
  // Inline "new folder" input: `creatingFolderIn` is the parent path the input
  // belongs under ("" = tree root), rendered nested inside that folder.
  creatingFolderIn: string | null;
  newFolderName: string;
  setNewFolderName: (v: string) => void;
  submitNewFolder: () => void;
  cancelNewFolder: () => void;
  /** Read-only viewer: suppress drag (context menu is gated in openContextMenu). */
  readOnly: boolean;
  /** Open the creation sheet for a folder (its row's "+"). */
  onCompose?: (dir: string) => void;
  /** Folder glyph or disclosure chevron on folder rows. */
  folderIcon: FolderIconStyle;
  /** Multi-select for bulk delete/move. Shift-click ranges; the row
   * checkboxes it brings up toggle one at a time. */
  selected: Set<string>;
  selectionActive: boolean;
  toggleSelected: (path: string) => void;
  selectRange: (path: string) => void;
  clearSelection: () => void;
};

export const TreeCtx = createContext<Ctx | null>(null);

export function useTreeCtx(): Ctx {
  const c = useContext(TreeCtx);
  if (!c) throw new Error("TreeCtx missing");
  return c;
}
