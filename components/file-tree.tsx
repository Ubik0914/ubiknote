"use client";

import { useRouter } from "next/navigation";
import {
  useCallback,
  useEffect,
  useMemo,
  useState,
  type MutableRefObject,
  useRef,
} from "react";
import { PopupMenu, type PopupMenuItem } from "@/components/popup-menu";
import { holdTreeChange } from "@/lib/workspace/optimistic-tree";
import { useT } from "@/components/i18n";
import type { FolderIconStyle } from "@/lib/workspace/settings-types";
import { useToast } from "@/components/toast";
import {
  HandledOperationError,
  type PerformOperation,
} from "@/components/workspace-operations";
import {
  apiBatch,
  apiDelete,
  apiRenameNote,
  apiRevert,
  apiUploadAsset,
  BatchApiError,
  isConflict,
  type BatchOp,
} from "@/lib/workspace/file-api";
import { dropFilename, fileToBase64, partitionDropFiles } from "@/lib/workspace/drop-upload";
import { uniqueAttachmentName } from "@/lib/workspace/path";
import { ARCHIVE_DIR, archivePathFor, unarchivePathFor } from "@/lib/workspace/archive";
import { useLongPressMenu } from "@/components/use-long-press-menu";
import { FolderPicker } from "@/components/folder-picker";
import { tapHaptic } from "@/lib/haptics";
import {
  ancestorDirs,
  buildNoteHref,
  collectDirPaths,
  collectFiles,
  filterNodes,
  flattenVisiblePaths,
  moveDestinations,
  subtreeDirs,
  topLevelSelection,
} from "@/lib/workspace/tree-utils";
import { folderPaths } from "@/lib/workspace/folders";
import type { TreeNode } from "@/lib/workspace/tree";
import { capabilitiesFor } from "@/lib/workspace/backend";
import {
  absoluteNoteUrl,
  workspaceRootHref as workspaceRootHrefFor,
} from "@/lib/workspace/workspace-ref";
import { writeClipboard } from "@/lib/workspace/clipboard";
import { storageKey } from "@/lib/branding";
import { publicHref, publicIndexHref } from "@/lib/publish/publish";
import {
  readPublishState,
  setPublishRule,
  subscribePublishState,
  type PublishState,
} from "@/lib/publish/publish-client";

import {
  ContextMenuState,
  ConfirmState,
  runWithOverwriteConfirm,
  notifyLinkUpdates,
  notifySkippedPaths,
  isFileDrag,
  findNodeByPath,
  flattenFilePaths,
  useActiveNotePath,
  TreeCtx,
} from "@/components/file-tree/shared";
import { NoteIconsProvider } from "@/components/file-tree/note-icons";
import { TreeItem, NewFolderInput } from "@/components/file-tree/tree-item";
import { contextMenuItems } from "@/components/file-tree/menu";
import { ConfirmDialog, SelectionBar, MoveDialog } from "@/components/file-tree/dialogs";

// ─── props ────────────────────────────────────────────────────────────────────

export type TreeControls = {
  toggleAll: () => void;
  revealPath?: (folderPath: string) => void;
  /**
   * The actions menu a note's row would open, for a note shown elsewhere —
   * the home's lists. Empty when the tree has no such note, or is read-only.
   * Each item acts through the tree, so rename, move, archive and delete
   * behave (and undo) exactly as they do from the row itself; renaming opens
   * the note's folders so the row being renamed is on screen.
   */
  menuItemsFor?: (path: string) => PopupMenuItem[];
};

type Props = {
  nodes: TreeNode[];
  owner: string;
  repo: string;
  gitRef: string;
  showDotDirs?: boolean;
  /** Folder glyph or disclosure chevron on folder rows (Settings → Appearance). */
  folderIcon?: FolderIconStyle;
  showClaudeMd?: boolean;
  showImages?: boolean;
  showHtml?: boolean;
  performOperation: PerformOperation;
  onNavigate?: () => void;
  newNoteRef?: MutableRefObject<
    ((templatePath?: string, intoDir?: string) => void) | null
  >;
  /**
   * Where new notes and archived notes go (Settings → Files). `noteFolder` is
   * "" when a new note should land beside whatever is open.
   */
  noteFolder?: string;
  /** Template a new note starts from when none was chosen (Settings → Files). */
  defaultTemplate?: string;
  archiveFolder?: string;
  newFolderRef?: MutableRefObject<((intoDir?: string) => void) | null>;
  /**
   * The "+" on a folder's row: open the creation sheet (page, folder, daily
   * note…) for that folder. The shell owns the sheet.
   */
  onCompose?: (dir: string) => void;
  /** Exposed control for the parent's sticky action bar. */
  controlsRef?: MutableRefObject<TreeControls | null>;
  /** Notifies the parent whether any directory is currently expanded. */
  onAnyOpenChange?: (anyOpen: boolean) => void;
  /**
   * Read-only viewer: suppress every write affordance (context menu with
   * rename/delete/new, drag-to-move). The server rejects writes regardless;
   * this keeps the UI from dangling actions that would just error.
   */
  readOnly?: boolean;
};

// ─── FileTree ─────────────────────────────────────────────────────────────────

export function FileTree({
  nodes,
  owner,
  repo,
  gitRef,
  showDotDirs = false,
  folderIcon = "folder",
  showClaudeMd = false,
  showImages = false,
  showHtml = true,
  performOperation,
  onNavigate,
  newNoteRef,
  noteFolder = "",
  defaultTemplate = "",
  archiveFolder = ARCHIVE_DIR,
  newFolderRef,
  onCompose,
  controlsRef,
  onAnyOpenChange,
  readOnly = false,
}: Props) {
  const router = useRouter();
  const activePath = useActiveNotePath(owner, repo);
  const visible = filterNodes(nodes, showDotDirs, showClaudeMd, showImages, showHtml);

  const toastCtx = useToast();
  const [draggedPath, setDraggedPath] = useState<string | null>(null);
  const [draggedIsDir, setDraggedIsDir] = useState(false);
  const [dropTargetPath, setDropTargetPath] = useState<string | null>(null);
  const [externalDropTarget, setExternalDropTarget] = useState<string | null>(null);
  const [contextMenu, setContextMenu] = useState<ContextMenuState>(null);
  // What the workspace publishes (#867), for the menus' publish items. Read
  // once per workspace (lib/publish/publish-client.ts keeps it).
  const canPublish = !readOnly && capabilitiesFor(owner, repo).sharing;
  const [publishState, setPublishState] = useState<PublishState | null>(null);
  useEffect(() => {
    if (!canPublish) return;
    let live = true;
    void readPublishState(owner, repo).then((st) => live && setPublishState(st));
    const off = subscribePublishState(owner, repo, setPublishState);
    return () => {
      live = false;
      off();
    };
  }, [canPublish, owner, repo]);
  const publishRules = useMemo(
    () =>
      canPublish && publishState?.available
        ? { notes: publishState.config?.notes ?? [], folders: publishState.config?.folders ?? [] }
        : null,
    [canPublish, publishState],
  );
  const [confirm, setConfirm] = useState<ConfirmState>(null);
  // Swipe-to-delete: only one note row reveals its delete button at a time.
  const [swipeOpenPath, setSwipeOpenPath] = useState<string | null>(null);
  const [renamingPath, setRenamingPath] = useState<string | null>(null);
  const [renameValue, setRenameValue] = useState("");
  const t = useT();
  const [creatingFolderIn, setCreatingFolderIn] = useState<string | null>(null);
  const [newFolderName, setNewFolderName] = useState("");
  // Multi-select: paths ⌘/Ctrl-click or Shift-click have picked, for bulk
  // delete/move. `selectAnchor` is where a Shift-click range starts from —
  // the last row a plain toggle (⌘/Ctrl-click, or the checkbox) landed on.
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [selectAnchor, setSelectAnchor] = useState<string | null>(null);
  const [moveDialogOpen, setMoveDialogOpen] = useState(false);
  // The single row whose Move item was picked from the actions menu, and whose
  // destination the folder picker is now asking for. Separate from
  // `moveDialogOpen`, which is the multi-select's bulk move.
  const [movingNode, setMovingNode] = useState<TreeNode | null>(null);
  // Single source of truth for which folders are expanded. Keeping this in the
  // parent (instead of per-item local state) means collapse-all reliably closes
  // every level — children and grandchildren alike — in one update. The set is
  // restored from localStorage after mount so a hard refresh keeps the tree in
  // the same shape the user left it.
  const openDirsStorageKey = storageKey(`openDirs:${owner}/${repo}`);
  const [openDirs, setOpenDirs] = useState<Set<string>>(
    () => new Set(ancestorDirs(activePath)),
  );
  const [openDirsHydrated, setOpenDirsHydrated] = useState(false);

  useEffect(() => {
    try {
      const stored = localStorage.getItem(openDirsStorageKey);
      if (stored) {
        const parsed = JSON.parse(stored);
        if (Array.isArray(parsed)) {
          // eslint-disable-next-line react-hooks/set-state-in-effect -- browser-only hydration
          setOpenDirs((prev) => {
            const next = new Set<string>(prev);
            for (const p of parsed) if (typeof p === "string") next.add(p);
            return next;
          });
        }
      }
    } catch {
      // ignore corrupt storage
    }
    setOpenDirsHydrated(true);
  }, [openDirsStorageKey]);

  useEffect(() => {
    if (!openDirsHydrated) return;
    try {
      localStorage.setItem(
        openDirsStorageKey,
        JSON.stringify(Array.from(openDirs)),
      );
    } catch {
      // ignore quota errors
    }
  }, [openDirs, openDirsHydrated, openDirsStorageKey]);

  // Auto-expand the folders leading to the active note when navigation changes it.
  useEffect(() => {
    if (!activePath) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- sync open folders to active route
    setOpenDirs((prev) => {
      const anc = ancestorDirs(activePath);
      if (anc.every((d) => prev.has(d))) return prev;
      const next = new Set(prev);
      for (const d of anc) next.add(d);
      return next;
    });
  }, [activePath]);

  const setDirOpen = useCallback((path: string, open: boolean) => {
    setOpenDirs((prev) => {
      if (open === prev.has(path)) return prev;
      const next = new Set(prev);
      if (open) next.add(path);
      else next.delete(path);
      return next;
    });
  }, []);

  // ⌘/Ctrl-click on a folder opens the whole thing — it and every folder
  // under it — rather than one level at a time. Built from the same filtered
  // list the rows come from, so it never opens a folder that isn't shown.
  const expandSubtree = useCallback(
    (path: string) => {
      const dirs = subtreeDirs(visible, path);
      if (dirs.length === 0) return;
      setOpenDirs((prev) => {
        const next = new Set(prev);
        for (const dir of dirs) next.add(dir);
        return next;
      });
    },
    [visible],
  );

  const anyOpen = openDirs.size > 0;

  // Every path a Shift-click range can span, in on-screen row order — only
  // descends into folders currently open, so a range can't silently sweep up
  // a collapsed folder's hidden contents.
  const visibleFlat = useMemo(
    () => flattenVisiblePaths(visible, openDirs),
    [visible, openDirs],
  );
  // What each selectable path is, so a bulk action knows whether to send a
  // "-dir" op for it. Built from the same filtered list rows come from, so it
  // never disagrees with what's actually clickable.
  const nodeKind = useMemo(() => {
    const m = new Map<string, "file" | "dir">();
    const walk = (list: TreeNode[]) => {
      for (const n of list) {
        m.set(n.path, n.type);
        if (n.type === "dir") walk(n.children);
      }
    };
    walk(visible);
    return m;
  }, [visible]);

  const clearSelection = useCallback(() => {
    setSelected(new Set());
    setSelectAnchor(null);
  }, []);

  const toggleSelected = useCallback((path: string) => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(path)) next.delete(path);
      else next.add(path);
      return next;
    });
    setSelectAnchor(path);
  }, []);

  const selectRange = useCallback(
    (path: string) => {
      const from = selectAnchor ?? path;
      const i1 = visibleFlat.indexOf(from);
      const i2 = visibleFlat.indexOf(path);
      if (i1 === -1 || i2 === -1) {
        setSelected(new Set([path]));
        setSelectAnchor(path);
        return;
      }
      const lo = Math.min(i1, i2);
      const hi = Math.max(i1, i2);
      setSelected(new Set(visibleFlat.slice(lo, hi + 1)));
      if (selectAnchor === null) setSelectAnchor(path);
    },
    [selectAnchor, visibleFlat],
  );

  // Escape clears an active selection — but not while something else (the
  // actions menu, a confirm/move dialog, a rename field) already owns it.
  useEffect(() => {
    if (selected.size === 0) return;
    function onKeyDown(e: KeyboardEvent) {
      if (e.key !== "Escape") return;
      if (contextMenu || confirm || moveDialogOpen || renamingPath) return;
      const tag = (document.activeElement as HTMLElement | null)?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA") return;
      clearSelection();
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [selected.size, contextMenu, confirm, moveDialogOpen, renamingPath, clearSelection]);

  const createDraftNote = useCallback(
    (folderPath: string, templatePath?: string, exactFolder = false) => {
      // The setting wins where there is one; otherwise the folder asked for
      // (the active one, or the folder whose menu was used). `exactFolder` is
      // for the one case where the folder is not a preference but part of what
      // is being made: a template has to land in the template folder.
      if (!exactFolder) folderPath = noteFolder || folderPath;
      // Navigate to the draft route — no file is created on the remote until
      // the user picks a name and saves. Via the workspace's root, so the local
      // workspace goes to /local/new rather than to a /workspace/... route that only
      // knows how to ask for a GitHub sign-in.
      const base = `${workspaceRootHrefFor(owner, repo)}/new`;
      const params = new URLSearchParams();
      if (folderPath) params.set("folder", folderPath);
      // The draft route reads the template and opens with its text already in
      // the editor; the file itself is still written only on save.
      // Nothing chosen: the workspace's default, if it has one. Choosing
      // "Blank note" from a menu that also lists templates is a choice, but
      // it arrives here the same way — so the default is what you get when
      // you did not open the menu at all.
      const template = templatePath ?? defaultTemplate;
      if (template) params.set("template", template);
      const query = params.toString();
      router.push(query ? `${base}?${query}` : base, {
        transitionTypes: ["nav-forward"],
      });
    },
    [owner, repo, router, noteFolder, defaultTemplate],
  );

  // Expose a "new note in the active folder" trigger to the parent via the
  // shared ref. Assigned in an effect (not during render) so it's set after
  // commit; the parent only invokes it from user events, which run later.
  useEffect(() => {
    if (!newNoteRef) return;
    const dir = activePath ? activePath.split("/").slice(0, -1).join("/") : "";
    newNoteRef.current = (templatePath, intoDir) =>
      createDraftNote(intoDir ?? dir, templatePath, intoDir !== undefined);
  }, [newNoteRef, activePath, createDraftNote]);

  const cancelNewFolder = useCallback(() => {
    setCreatingFolderIn(null);
    setNewFolderName("");
  }, []);

  const submitNewFolder = useCallback(() => {
    const raw = newFolderName.trim();
    const parentPath = creatingFolderIn ?? "";
    cancelNewFolder();
    if (!raw) return;
    const folderPath = parentPath ? `${parentPath}/${raw}` : raw;
    performOperation(
      `Creating folder "${raw}"...`,
      async () => {
        try {
          await apiBatch(owner, repo, gitRef, `Create folder ${folderPath}`, [
            { kind: "put", path: `${folderPath}/.meta`, content: "", ifAbsent: true },
          ]);
        } catch (err) {
          if (isConflict(err)) {
            throw new Error(`Folder "${raw}" already exists.`);
          }
          throw err;
        }
      },
      { success: `Created folder "${raw}"` },
    );
  }, [newFolderName, creatingFolderIn, cancelNewFolder, performOperation, owner, repo, gitRef]);

  // Same pattern for the "new folder in the active folder" trigger.
  useEffect(() => {
    if (!newFolderRef) return;
    const dir = activePath ? activePath.split("/").slice(0, -1).join("/") : "";
    newFolderRef.current = (intoDir?: string) => {
      const target = intoDir ?? dir;
      setCreatingFolderIn(target);
      setNewFolderName("");
      // The input is drawn inside its folder, so the folder has to be open.
      if (target) {
        setOpenDirs((prev) => {
          const next = new Set(prev);
          for (const d of ancestorDirs(`${target}/x`)) next.add(d);
          return next;
        });
      }
    };
  }, [newFolderRef, activePath, setOpenDirs]);

  useEffect(() => {
    if (!controlsRef) return;
    const toggleAll = () => {
      const v = filterNodes(nodes, showDotDirs, showClaudeMd, showImages, showHtml);
      setOpenDirs((prev) =>
        prev.size > 0 ? new Set() : new Set(collectDirPaths(v)),
      );
    };
    const revealPath = (folderPath: string) => {
      const parts = folderPath.split("/");
      const ancestors = parts.map((_, i) => parts.slice(0, i + 1).join("/"));
      setOpenDirs((prev) => {
        if (ancestors.every((a) => prev.has(a))) return prev;
        const next = new Set(prev);
        for (const a of ancestors) next.add(a);
        return next;
      });
    };
    const menuItemsFor = (path: string): PopupMenuItem[] => {
      if (readOnly) return [];
      const node = findNodeByPath(nodes, path);
      if (!node) return [];
      return contextMenuItems(
        node,
        (action, target) => {
          if (action === "rename") {
            const parent = target.path.includes("/") ? target.path.slice(0, target.path.lastIndexOf("/")) : "";
            if (parent) revealPath(parent);
          }
          contextActionRef.current(action, target);
        },
        t,
        archiveFolder,
        !!onCompose,
        publishRules,
      );
    };
    controlsRef.current = { toggleAll, revealPath, menuItemsFor };
    return () => {
      if (controlsRef.current?.toggleAll === toggleAll) {
        controlsRef.current = null;
      }
    };
  }, [controlsRef, nodes, showDotDirs, showClaudeMd, showImages, showHtml, readOnly, t, archiveFolder, onCompose, publishRules]);

  useEffect(() => {
    onAnyOpenChange?.(anyOpen);
  }, [anyOpen, onAnyOpenChange]);

  // Undo for a move or a rename: the change it made is reverted — a commit on
  // GitHub, the tab's own record in the local workspace (#880). `held` is
  // filled in by the operation once it has landed, which is before its
  // success toast (and so its Undo button) is shown.
  const undoAction = useCallback(
    (held: { commit: string | null }, restored: string, back?: { from: string; to: string }) => {
      if (!capabilitiesFor(owner, repo).undo) return undefined;
      return {
        label: "Undo",
        onClick: () => {
          const commit = held.commit;
          if (!commit) {
            toastCtx?.toast("error", "This change can no longer be undone.");
            return;
          }
          held.commit = null;
          performOperation(
            "Undoing…",
            async () => {
              await apiRevert(owner, repo, gitRef, commit);
              // Leave a note that is about to be gone from under the reader.
              if (back && activePath) {
                if (activePath === back.from) router.push(buildNoteHref(owner, repo, back.to));
                else if (activePath.startsWith(`${back.from}/`)) {
                  router.push(buildNoteHref(owner, repo, back.to + activePath.slice(back.from.length)));
                }
              }
            },
            { success: restored },
          );
        },
      };
    },
    [owner, repo, gitRef, performOperation, toastCtx, activePath, router],
  );

  // One item into one folder. Both ways of asking for a move end here — the
  // mouse drag below, and the row menu's Move item — so a dragged move and a
  // picked one are the same operation, down to the overwrite confirmation and
  // the rule that moving something back where it already is does nothing.
  const moveOne = useCallback(
    (path: string, isDir: boolean, targetFolderPath: string) => {
      const filename = path.split("/").pop()!;
      const newPath = targetFolderPath
        ? `${targetFolderPath}/${filename}`
        : filename;
      const intoOwnSubtree =
        isDir &&
        (targetFolderPath === path || targetFolderPath.startsWith(`${path}/`));
      if (newPath === path || intoOwnSubtree) return;
      const targetLabel = targetFolderPath || "root";
      const held: { commit: string | null } = { commit: null };
      if (isDir) {
        runWithOverwriteConfirm(
          performOperation,
          setConfirm,
          `Moving folder "${filename}" to "${targetLabel}"...`,
          (overwrite) =>
            apiBatch(
              owner,
              repo,
              gitRef,
              `Move folder ${path} → ${newPath}`,
              [{ kind: "move-dir", oldPath: path, newPath }],
              { overwrite },
            ).then((res) => {
              held.commit = res?.commitSha ?? null;
              notifySkippedPaths(toastCtx, res);
            }),
          {
            title: "Merge folders",
            message: `A folder named "${filename}" already exists in "${targetLabel}". Merge into it? Notes with the same name will be overwritten.`,
          },
          {
            success: `Moved folder "${filename}" to "${targetLabel}"`,
            successAction: undoAction(held, `Moved folder "${filename}" back`, { from: newPath, to: path }),
          },
        );
      } else {
        const shortName = filename.replace(/\.md$/i, "");
        runWithOverwriteConfirm(
          performOperation,
          setConfirm,
          `Moving "${shortName}" to "${targetLabel}"...`,
          (overwrite) =>
            apiBatch(
              owner,
              repo,
              gitRef,
              `Move ${path} → ${newPath}`,
              [{ kind: "move", oldPath: path, newPath }],
              { overwrite },
            ).then((res) => {
              held.commit = res?.commitSha ?? null;
            }),
          {
            title: "Overwrite note",
            message: `A note named "${shortName}" already exists in "${targetLabel}". Moving will replace its content.`,
          },
          {
            success: `Moved "${shortName}" to "${targetLabel}"`,
            successAction: undoAction(held, `Moved "${shortName}" back`, { from: newPath, to: path }),
          },
        );
      }
      // Open the destination chain so the moved item is visible where it lands
      // once the tree refreshes.
      setOpenDirs((prev) => {
        const next = new Set(prev);
        for (const dir of ancestorDirs(`${newPath}/x`)) next.add(dir);
        return next;
      });
    },
    [owner, repo, gitRef, performOperation, setConfirm, setOpenDirs, toastCtx, undoAction],
  );

  const handleDrop = useCallback(
    (targetFolderPath: string) => {
      if (!draggedPath) return;
      moveOne(draggedPath, draggedIsDir, targetFolderPath);
      setDraggedPath(null);
      setDropTargetPath(null);
    },
    [draggedPath, draggedIsDir, moveOne],
  );

  // Whether the current drag may drop on this folder: a folder can't be
  // dropped on itself or into its own subtree, and a drop that wouldn't move
  // anything (same parent) is rejected so the cursor signals it.
  function isValidDropTarget(targetFolderPath: string): boolean {
    if (!draggedPath) return false;
    if (
      draggedIsDir &&
      (targetFolderPath === draggedPath ||
        targetFolderPath.startsWith(`${draggedPath}/`))
    ) {
      return false;
    }
    const name = draggedPath.split("/").pop()!;
    const newPath = targetFolderPath ? `${targetFolderPath}/${name}` : name;
    return newPath !== draggedPath;
  }

  // Touch's route to a row's actions menu — and only that. Holding used to
  // start a drag too, the touch counterpart of the HTML5 drag above, but
  // dragging a row across a list you are also scrolling, under a finger that
  // covers the target, was easy to trigger by accident and hard to land on
  // purpose. The menu's Move item replaces it: you name the folder instead of
  // aiming at it. The mouse keeps its drag, where a cursor makes it precise.
  const longPress = useLongPressMenu(!readOnly, {
    onMenuOpen: (path) => {
      const node = findNodeByPath(nodes, path);
      if (node) {
        tapHaptic();
        openContextMenu(node);
      }
    },
  });

  // Commit files dropped from the desktop into `targetFolder` ("" = repo root).
  // Only images and Markdown are written (the workspace's write policy); every
  // dropped file gets a collision-free name, so a drop only ever *adds* files —
  // it never overwrites an existing note or attachment. Images are committed
  // one-per-commit through the upload endpoint; Markdown notes go in a single
  // batch commit. `performOperation` shows the status pill, refreshes the tree
  // once everything lands, and serialises against other tree writes.
  const handleExternalDrop = useCallback(
    (targetFolder: string, list: FileList | File[]) => {
      if (readOnly) return;
      const files = Array.from(list);
      if (files.length === 0) return;

      const { images, markdown, unsupported } = partitionDropFiles(files);

      // The local (IndexedDB) workspace has no server asset store, so images can't
      // be committed there yet — notes still can, via the local batch backend.
      // Dropped images only go anywhere if the backend has an asset store (#467).
      const canStoreAssets = capabilitiesFor(owner, repo).assets;
      const skippedImages = canStoreAssets ? 0 : images.length;
      const usableImages = canStoreAssets ? images : [];

      const total = usableImages.length + markdown.length;
      if (total === 0) {
        if (skippedImages > 0) {
          toastCtx?.toast(
            "info",
            "Image attachments aren't supported in this workspace yet.",
          );
        } else {
          toastCtx?.toast(
            "error",
            "Only image and Markdown files can be uploaded.",
          );
        }
        return;
      }

      const targetLabel = targetFolder || "root";
      // Names already taken, seeded from the current tree and extended as this
      // batch reserves each new name so two dropped files can't collide.
      const known = flattenFilePaths(nodes);
      const nameFor = (file: File): string | null => {
        const desired = dropFilename(file);
        if (!desired) return null;
        const name = uniqueAttachmentName(targetFolder, desired, known);
        const path = targetFolder ? `${targetFolder}/${name}` : name;
        known.push(path);
        return path;
      };

      performOperation(
        total === 1
          ? `Uploading 1 file to "${targetLabel}"...`
          : `Uploading ${total} files to "${targetLabel}"...`,
        async () => {
          let succeeded = 0;
          let failed = 0;

          // Images: each is its own create-only commit via the upload route.
          for (const file of usableImages) {
            const path = nameFor(file);
            if (!path) {
              failed += 1;
              continue;
            }
            try {
              const contentBase64 = await fileToBase64(file);
              await apiUploadAsset(owner, repo, gitRef, path, contentBase64);
              succeeded += 1;
            } catch (error) {
              // Signed out: the browser is already on its way to sign in again.
              if (error instanceof BatchApiError && error.status === 401) return;
              failed += 1;
            }
          }

          // Markdown: one batch commit for every dropped note.
          const noteOps: Extract<BatchOp, { kind: "put" }>[] = [];
          for (const file of markdown) {
            const path = nameFor(file);
            if (!path) {
              failed += 1;
              continue;
            }
            try {
              const content = await file.text();
              noteOps.push({ kind: "put", path, content, ifAbsent: true });
            } catch {
              failed += 1;
            }
          }
          if (noteOps.length > 0) {
            try {
              await apiBatch(
                owner,
                repo,
                gitRef,
                noteOps.length === 1
                  ? `Add note ${noteOps[0].path}`
                  : `Add ${noteOps.length} notes`,
                noteOps,
              );
              succeeded += noteOps.length;
            } catch {
              failed += noteOps.length;
            }
          }

          if (unsupported.length > 0 || skippedImages > 0) {
            const ignored = unsupported.length + skippedImages;
            toastCtx?.toast(
              "info",
              ignored === 1
                ? "Skipped 1 file — only images and Markdown can be uploaded."
                : `Skipped ${ignored} files — only images and Markdown can be uploaded.`,
            );
          }
          if (failed > 0) {
            toastCtx?.toast(
              "error",
              failed === total
                ? "Failed to upload files"
                : `Failed to upload ${failed} of ${total} files`,
            );
          }
          if (succeeded > 0) {
            toastCtx?.toast(
              "success",
              succeeded === 1
                ? `Uploaded 1 file to "${targetLabel}"`
                : `Uploaded ${succeeded} files to "${targetLabel}"`,
            );
            // Reveal the destination so the freshly-committed files are visible
            // once the tree refresh (performOperation's resolve) lands.
            if (targetFolder) {
              setOpenDirs((prev) => {
                const next = new Set(prev);
                for (const dir of ancestorDirs(`${targetFolder}/x`)) next.add(dir);
                return next;
              });
            }
          } else {
            // Nothing committed: skip the tree refresh and the generic error
            // toast (already surfaced above).
            throw new HandledOperationError();
          }
        },
        // The result toasts are raised above, per outcome: how many landed,
        // how many failed, how many were skipped.
        { success: null },
      );
    },
    [readOnly, owner, repo, gitRef, nodes, performOperation, toastCtx, setOpenDirs],
  );

  const openContextMenu = useCallback((node: TreeNode) => {
    // Read-only viewers get no rename/delete/new menu (it's the single entry
    // point for every tree write, so gating it here covers them all).
    if (readOnly) return;
    setContextMenu({ node });
  }, [setContextMenu, readOnly]);

  const startRename = useCallback((node: TreeNode) => {
    setRenamingPath(node.path);
    // Edit the stem only; the extension (`.md` for notes, the image's own for
    // pictures) is re-applied on submit. Folders have no extension.
    setRenameValue(
      node.type === "dir"
        ? node.name
        : node.name.replace(/\.[^.]+$/, ""),
    );
  }, []);

  const cancelRename = useCallback(() => {
    setRenamingPath(null);
    setRenameValue("");
  }, []);

  const submitRename = useCallback(
    (node: TreeNode) => {
      const raw = renameValue.trim();
      cancelRename();
      if (!raw) return;
      const held: { commit: string | null } = { commit: null };
      const landed = (res: { commitSha?: string } | undefined) => {
        held.commit = res?.commitSha ?? null;
        return res;
      };

      if (node.type === "file" && node.isImage) {
        // Images keep their own extension; the rename input edited the stem.
        const dir = node.path.split("/").slice(0, -1).join("/");
        const ext = node.name.slice(node.name.lastIndexOf("."));
        const newName = raw.toLowerCase().endsWith(ext.toLowerCase())
          ? raw
          : `${raw}${ext}`;
        const newPath = dir ? `${dir}/${newName}` : newName;
        if (newPath === node.path) return;
        runWithOverwriteConfirm(
          performOperation,
          setConfirm,
          `Renaming "${node.name}" to "${newName}"...`,
          (overwrite) =>
            apiRenameNote(
              owner,
              repo,
              gitRef,
              node.path,
              newPath,
              `Rename ${node.path} → ${newPath}`,
              { overwrite },
            ).then((res) => notifyLinkUpdates(toastCtx, landed(res))),
          {
            title: "Overwrite image",
            message: `An image named "${newName}" already exists here. Renaming will replace it.`,
          },
          {
            success: `Renamed "${node.name}" to "${newName}"`,
            successAction: undoAction(held, `Renamed back to "${node.name}"`, { from: newPath, to: node.path }),
          },
        );
      } else if (node.type === "file") {
        const dir = node.path.split("/").slice(0, -1).join("/");
        const newName = raw.toLowerCase().endsWith(".md") ? raw : `${raw}.md`;
        const newPath = dir ? `${dir}/${newName}` : newName;
        if (newPath === node.path) return;
        runWithOverwriteConfirm(
          performOperation,
          setConfirm,
          `Renaming "${node.name.replace(/\.md$/i, "")}" to "${raw}"...`,
          (overwrite) =>
            apiRenameNote(
              owner,
              repo,
              gitRef,
              node.path,
              newPath,
              `Rename ${node.path} → ${newPath}`,
              { overwrite },
            ).then((res) => notifyLinkUpdates(toastCtx, landed(res))),
          {
            title: "Overwrite note",
            message: `A note named "${raw}" already exists here. Renaming will replace its content.`,
          },
          {
            success: `Renamed "${node.name.replace(/\.md$/i, "")}" to "${raw.replace(/\.md$/i, "")}"`,
            successAction: undoAction(held, `Renamed back to "${node.name.replace(/\.md$/i, "")}"`, {
              from: newPath,
              to: node.path,
            }),
          },
        );
      } else {
        const parts = node.path.split("/");
        parts[parts.length - 1] = raw;
        const newFolderPath = parts.join("/");
        if (newFolderPath === node.path) return;
        // A single server-side op that moves every file under the folder
        // (including `.meta` markers). Expanding per file on the client used
        // to blow past the batch route's operation cap on large folders.
        runWithOverwriteConfirm(
          performOperation,
          setConfirm,
          `Renaming folder "${node.name}" to "${raw}"...`,
          (overwrite) =>
            apiBatch(
              owner,
              repo,
              gitRef,
              `Rename folder ${node.path} → ${newFolderPath}`,
              [{ kind: "move-dir", oldPath: node.path, newPath: newFolderPath }],
              { overwrite },
            ).then((res) => notifySkippedPaths(toastCtx, landed(res))),
          {
            title: "Merge folders",
            message: `A folder named "${raw}" already exists here. Merge into it? Notes with the same name will be overwritten.`,
          },
          {
            success: `Renamed folder "${node.name}" to "${raw}"`,
            successAction: undoAction(held, `Renamed folder back to "${node.name}"`, {
              from: newFolderPath,
              to: node.path,
            }),
          },
        );
      }
    },
    [renameValue, owner, repo, gitRef, performOperation, cancelRename, setConfirm, toastCtx, undoAction],
  );

  // Leave the route of a note that is about to disappear so the user isn't
  // left staring at a "Note not found" page after the tree refreshes.
  const workspaceRootHref = workspaceRootHrefFor(owner, repo);

  /**
   * A delete, optimistically: what it removes leaves the tree and the toast
   * with its Undo is up the moment it is asked for — not once GitHub has
   * committed it, and not after whatever write is still in flight ahead of it
   * (the shell sends them one at a time). A failure puts the rows back and
   * says why, with Retry. Undo is the same in reverse: the rows are back at
   * once, and the revert goes out behind the delete it undoes.
   */
  const deleteOptimistically = useCallback(
    (o: {
      /** What leaves the tree: files, and folders with everything in them. */
      removed: string[];
      /** Every file Undo brings back (a folder's `.meta` marker included). */
      restored: string[];
      /** Sends the delete; resolves to its commit, which Undo reverts. */
      send: () => Promise<string | null>;
      text: { deleting: string; deleted: string; restoring: string; restored: string; cantRestore: string };
    }) => {
      const hold = holdTreeChange(
        owner,
        repo,
        o.removed.map((path) => ({ kind: "remove" as const, path })),
      );
      let commit: string | null = null;
      let failed = false;
      let undone = false;
      const undo = () => {
        if (undone) return;
        undone = true;
        const back = holdTreeChange(
          owner,
          repo,
          o.restored.map((path) => ({ kind: "add" as const, path })),
        );
        toastCtx?.toast("success", o.text.restored);
        performOperation(
          o.text.restoring,
          async () => {
            // The delete never happened, so there is nothing to put back.
            if (failed) return back.landed();
            if (!commit) {
              back.failed();
              throw new Error(o.text.cantRestore);
            }
            try {
              await apiRevert(owner, repo, gitRef, commit);
              back.landed();
            } catch (err) {
              back.failed();
              throw err;
            }
          },
          { success: null },
        );
      };
      toastCtx?.toast("success", o.text.deleted, { action: { label: "Undo", onClick: undo } });
      performOperation(
        o.text.deleting,
        async () => {
          try {
            commit = await o.send();
            failed = false;
            hold.landed();
          } catch (err) {
            failed = true;
            hold.failed();
            throw err;
          }
        },
        // Its toasts are raised above, when it is asked for.
        { success: null },
      );
    },
    [owner, repo, gitRef, performOperation, toastCtx],
  );

  // Archive / unarchive: a plain move to a fully known destination (see
  // lib/workspace/archive.ts). Unlike a drag, which moves *into* a folder and
  // derives the name, the whole path is decided up front — which is also what
  // makes Undo exact: it is the same move in reverse, no commit to revert.
  const archiveNode = useCallback(
    (node: TreeNode, newPath: string, toArchive: boolean) => {
      const label =
        node.type === "dir" ? node.name : node.name.replace(/\.md$/i, "");
      const verb = toArchive ? "Archive" : "Unarchive";
      const verbing = toArchive ? "Archiving" : "Unarchiving";
      const verbed = toArchive ? "Archived" : "Unarchived";
      const move = (from: string, to: string): BatchOp =>
        node.type === "dir"
          ? { kind: "move-dir", oldPath: from, newPath: to }
          : { kind: "move", oldPath: from, newPath: to };

      // Keep the reader with the note they were looking at rather than
      // stranding them on a URL that no longer resolves.
      const follow = (from: string, to: string) => {
        if (!activePath) return;
        if (activePath === from) {
          router.push(buildNoteHref(owner, repo, to));
        } else if (activePath.startsWith(`${from}/`)) {
          router.push(
            buildNoteHref(owner, repo, to + activePath.slice(from.length)),
          );
        }
      };

      runWithOverwriteConfirm(
        performOperation,
        setConfirm,
        `${verbing} "${label}"...`,
        (overwrite) =>
          apiBatch(
            owner,
            repo,
            gitRef,
            `${verb} ${node.path}`,
            [move(node.path, newPath)],
            { overwrite },
          ).then((res) => {
            notifySkippedPaths(toastCtx, res);
            follow(node.path, newPath);
          }),
        {
          title: toArchive ? "Overwrite in archive" : "Overwrite",
          message: `"${label}" already exists at the destination. Continuing will replace it.`,
        },
        {
          success: `${verbed} "${label}"`,
          successAction: {
            label: "Undo",
            onClick: () =>
              performOperation(
                `Restoring "${label}"...`,
                async () => {
                  await apiBatch(
                    owner,
                    repo,
                    gitRef,
                    `${toArchive ? "Unarchive" : "Archive"} ${newPath}`,
                    [move(newPath, node.path)],
                  );
                  follow(newPath, node.path);
                },
                { success: `Restored "${label}"` },
              ),
          },
        },
      );

      // Reveal the destination so the moved item is visible once the tree
      // refreshes, rather than silently landing in a collapsed folder.
      setOpenDirs((prev) => {
        const next = new Set(prev);
        for (const dir of ancestorDirs(`${newPath}/x`)) next.add(dir);
        return next;
      });
    },
    [
      owner,
      repo,
      gitRef,
      activePath,
      router,
      performOperation,
      setConfirm,
      setOpenDirs,
      toastCtx,
    ],
  );

  // Bulk delete: one batch commit covering every top-level selected path, so
  // Undo is a single revert regardless of how many items were picked.
  const requestBulkDelete = useCallback(() => {
    const topPaths = topLevelSelection(Array.from(selected));
    if (topPaths.length === 0) return;
    const n = topPaths.length;
    setConfirm({
      title: `Delete ${n} item${n === 1 ? "" : "s"}`,
      message: `Delete ${n} selected item${n === 1 ? "" : "s"}? You can undo this right after.`,
      onConfirm: () => {
        setConfirm(null);
        const affectsActive =
          activePath !== undefined &&
          topPaths.some(
            (p) => activePath === p || activePath.startsWith(`${p}/`),
          );
        // What Undo brings back: each file, and everything in each folder.
        const restored = topPaths.flatMap((p) => {
          const node = nodeKind.get(p) === "dir" ? findNodeByPath(nodes, p) : null;
          if (!node) return [p];
          return [
            ...collectFiles(node).map((f) => f.path),
            ...(node.hasMeta ? [`${node.path}/.meta`] : []),
          ];
        });
        deleteOptimistically({
          removed: topPaths,
          restored,
          send: async () => {
            const ops: BatchOp[] = topPaths.map((p) =>
              nodeKind.get(p) === "dir"
                ? { kind: "delete-dir", path: p }
                : { kind: "delete", path: p },
            );
            const res = await apiBatch(owner, repo, gitRef, `Delete ${n} items`, ops);
            notifySkippedPaths(toastCtx, res);
            return res?.commitSha ?? null;
          },
          text: {
            deleting: `Deleting ${n} items...`,
            deleted: `Deleted ${n} items`,
            restoring: `Restoring ${n} items...`,
            restored: `Restored ${n} items`,
            cantRestore:
              "Couldn't restore automatically — recover the items from the repository's Git history instead.",
          },
        });
        if (affectsActive) router.push(workspaceRootHref, { transitionTypes: ["nav-back"] });
        clearSelection();
      },
    });
  }, [
    deleteOptimistically,
    nodes,
    selected,
    activePath,
    nodeKind,
    owner,
    repo,
    gitRef,
    setConfirm,
    router,
    workspaceRootHref,
    toastCtx,
    clearSelection,
  ]);

  // Bulk move: everything selected lands in one folder, in one batch commit.
  // Mirrors handleDrop's single-item logic (same own-subtree guard, same
  // overwrite-confirm flow) just applied to a list of top-level paths.
  const submitBulkMove = useCallback(
    (targetFolderRaw: string) => {
      const targetFolder = targetFolderRaw.trim().replace(/^\/+|\/+$/g, "");
      setMoveDialogOpen(false);
      const topPaths = topLevelSelection(Array.from(selected));
      if (topPaths.length === 0) return;
      const targetLabel = targetFolder || "root";
      const ops: BatchOp[] = [];
      let skipped = 0;
      let followTo: string | undefined;
      for (const p of topPaths) {
        const kind = nodeKind.get(p);
        const name = p.split("/").pop()!;
        const newPath = targetFolder ? `${targetFolder}/${name}` : name;
        const intoOwnSubtree =
          kind === "dir" &&
          (targetFolder === p || targetFolder.startsWith(`${p}/`));
        if (newPath === p || intoOwnSubtree) {
          skipped += 1;
          continue;
        }
        ops.push(
          kind === "dir"
            ? { kind: "move-dir", oldPath: p, newPath }
            : { kind: "move", oldPath: p, newPath },
        );
        if (activePath === p) followTo = newPath;
        else if (activePath?.startsWith(`${p}/`))
          followTo = newPath + activePath.slice(p.length);
      }
      if (ops.length === 0) {
        if (skipped > 0) toastCtx?.toast("info", "Nothing to move.");
        clearSelection();
        return;
      }
      runWithOverwriteConfirm(
        performOperation,
        setConfirm,
        `Moving ${ops.length} item${ops.length === 1 ? "" : "s"} to "${targetLabel}"...`,
        (overwrite) =>
          apiBatch(
            owner,
            repo,
            gitRef,
            `Move ${ops.length} items → ${targetLabel}`,
            ops,
            { overwrite },
          ).then((res) => {
            notifySkippedPaths(toastCtx, res);
            if (followTo) router.push(buildNoteHref(owner, repo, followTo));
          }),
        {
          title: "Overwrite items",
          message: `Some of the selected items already exist in "${targetLabel}". Continuing will replace them.`,
        },
        {
          success: `Moved ${ops.length} item${ops.length === 1 ? "" : "s"} to "${targetLabel}"`,
        },
      );
      if (skipped > 0) {
        toastCtx?.toast(
          "info",
          skipped === 1
            ? "1 item was already there and was skipped."
            : `${skipped} items were already there and were skipped.`,
        );
      }
      setOpenDirs((prev) => {
        const next = new Set(prev);
        for (const dir of ancestorDirs(`${targetFolder}/x`)) next.add(dir);
        return next;
      });
      clearSelection();
    },
    [
      selected,
      nodeKind,
      activePath,
      owner,
      repo,
      gitRef,
      performOperation,
      setConfirm,
      router,
      toastCtx,
      setOpenDirs,
      clearSelection,
    ],
  );

  // The same handler, for menus opened from outside the tree (menuItemsFor):
  // read through a ref so the controls are not rebuilt on every render.
  const contextActionRef = useRef(handleContextAction);
  useEffect(() => {
    contextActionRef.current = handleContextAction;
  });

  function handleContextAction(action: string, node: TreeNode) {
    setContextMenu(null);
    switch (action) {
      case "rename":
        startRename(node);
        break;
      case "move":
        setMovingNode(node);
        break;
      case "publish-folder":
      case "unpublish-folder":
      case "publish-note":
      case "unpublish-note": {
        const on = action.startsWith("publish");
        const kind = action.endsWith("folder") ? "folder" : "note";
        void setPublishRule(owner, repo, gitRef, kind, node.path, on).then(
          (answer) => {
            const href = kind === "note" ? publicHref(owner, repo, node.path) : publicIndexHref(owner, repo);
            toastCtx?.toast(
              "success",
              on ? t("tree.published", { n: answer.pages.length }) : t("tree.unpublished"),
              on ? { action: { label: t("publish.open"), onClick: () => window.open(href, "_blank", "noopener") } } : undefined,
            );
          },
          (e: unknown) => toastCtx?.toast("error", e instanceof Error ? e.message : t("publish.failed")),
        );
        break;
      }
      case "copy-url":
      case "copy-path": {
        // A link to open the note somewhere else, or the vault-relative path
        // to paste into a `[[link]]` or hand to a tool. The link is absolute,
        // because the point of copying it is to use it off this page.
        const what = action === "copy-url" ? "url" : "path";
        const text =
          what === "url"
            ? absoluteNoteUrl(window.location.origin, owner, repo, node.path)
            : node.path;
        void writeClipboard(text).then((ok) => {
          toastCtx?.toast(
            ok ? "success" : "error",
            ok ? t(`copy.${what}.done`) : t("copy.failed"),
          );
        });
        break;
      }
      case "delete-file": {
        // No "are you sure": the note is gone from the list at once and the
        // toast's Undo brings it straight back.
        const shortName = node.name.replace(/\.md$/i, "");
        deleteOptimistically({
          removed: [node.path],
          restored: [node.path],
          send: async () => (await apiDelete(owner, repo, gitRef, node.path)).commitSha ?? null,
          text: {
            deleting: `Deleting "${shortName}"...`,
            deleted: `Deleted "${shortName}"`,
            restoring: `Restoring "${shortName}"...`,
            restored: `Restored "${shortName}"`,
            cantRestore:
              "Couldn't restore automatically — recover the note from the repository's Git history instead.",
          },
        });
        if (node.path === activePath) router.push(workspaceRootHref, { transitionTypes: ["nav-back"] });
        break;
      }
      case "archive":
      case "unarchive": {
        const toArchive = action === "archive";
        const newPath = toArchive
          ? archivePathFor(node.path, archiveFolder)
          : unarchivePathFor(node.path, archiveFolder);
        if (!newPath) break; // menu shouldn't offer it, but never guess a target
        archiveNode(node, newPath, toArchive);
        break;
      }
      case "new-note":
        createDraftNote(node.path);
        break;
      case "new-folder":
        // Adding a directory is only reachable here (long-press → フォルダを追加):
        // open the folder and drop an inline name input inside it.
        setDirOpen(node.path, true);
        setCreatingFolderIn(node.path);
        setNewFolderName("");
        break;
      case "delete-folder": {
        const files = collectFiles(node);
        setConfirm({
          title: "Delete folder",
          message: `Delete the "${node.name}" folder and the ${files.length} notes inside it? You can undo this right after.`,
          onConfirm: () => {
            setConfirm(null);
            // A single server-side op that deletes every file under the
            // folder — enumerating per file here used to blow past the batch
            // route's operation cap on large folders. Undo reverts the
            // delete commit, so no size-capped content snapshot is needed.
            deleteOptimistically({
              removed: [node.path],
              restored: [
                ...files.map((f) => f.path),
                ...(node.hasMeta ? [`${node.path}/.meta`] : []),
              ],
              send: async () => {
                const res = await apiBatch(owner, repo, gitRef, `Delete folder ${node.path}`, [
                  { kind: "delete-dir", path: node.path },
                ]);
                notifySkippedPaths(toastCtx, res);
                return res?.commitSha ?? null;
              },
              text: {
                deleting: `Deleting folder "${node.name}"...`,
                deleted: `Deleted folder "${node.name}"`,
                restoring: `Restoring folder "${node.name}"...`,
                restored: `Restored folder "${node.name}"`,
                cantRestore:
                  "Couldn't restore automatically — recover the folder from the repository's Git history instead.",
              },
            });
            if (
              activePath !== undefined &&
              files.some((f) => f.path === activePath)
            ) {
              router.push(workspaceRootHref, { transitionTypes: ["nav-back"] });
            }
          },
        });
        break;
      }
    }
  }

  return (
    <TreeCtx.Provider
      value={{
        owner,
        repo,
        gitRef,
        activePath,
        draggedPath,
        dropTargetPath,
        setDraggedPath,
        setDraggedIsDir,
        setDropTargetPath,
        handleDrop,
        isValidDropTarget,
        longPress,
        externalDropTarget,
        setExternalDropTarget,
        handleExternalDrop,
        openContextMenu,
        handleContextAction,
        swipeOpenPath,
        setSwipeOpenPath,
        renamingPath,
        renameValue,
        setRenameValue,
        submitRename,
        cancelRename,
        onNavigate,
        openDirs,
        setDirOpen,
        expandSubtree,
        creatingFolderIn,
        newFolderName,
        setNewFolderName,
        submitNewFolder,
        cancelNewFolder,
        readOnly,
        onCompose,
        folderIcon,
        selected,
        selectionActive: selected.size > 0,
        toggleSelected,
        selectRange,
        clearSelection,
      }}
    >
      {selected.size > 0 && !readOnly && (
        <SelectionBar
          count={selected.size}
          onMove={() => setMoveDialogOpen(true)}
          onDelete={requestBulkDelete}
          onClear={clearSelection}
        />
      )}
      <ul
        // Empty space in the tree is the repo root as a move destination, for
        // touch drags as well as OS-file drops.
        // Mobile shows larger file/folder names for touch readability; desktop
        // keeps the denser text-sm. See issue #186.
        className={[
          "min-h-24 text-base md:text-sm",
          // Highlight the whole tree while OS files hover empty space (→ root).
          !readOnly && externalDropTarget === ""
            ? "rounded-md bg-blue-50/60 ring-1 ring-inset ring-blue-400/50 dark:bg-blue-900/20"
            : "",
        ]
          .join(" ")
          .trim()}
        onDragOver={(e) => {
          if (isFileDrag(e)) {
            if (readOnly) return;
            e.preventDefault();
            e.dataTransfer.dropEffect = "copy";
            if (externalDropTarget !== "") setExternalDropTarget("");
            return;
          }
          if (!isValidDropTarget("")) return;
          e.preventDefault();
          if (dropTargetPath === null) setDropTargetPath("");
        }}
        onDragLeave={(e) => {
          // Only clear when the pointer actually leaves the tree, not when it
          // crosses between rows inside it.
          const related = e.relatedTarget as Node | null;
          if (related && e.currentTarget.contains(related)) return;
          setExternalDropTarget(null);
        }}
        onDrop={(e) => {
          if (isFileDrag(e)) {
            e.preventDefault();
            setExternalDropTarget(null);
            handleExternalDrop("", e.dataTransfer.files);
            return;
          }
          e.preventDefault();
          handleDrop("");
        }}
        // A touch anywhere outside the swiped-open row closes it — it doesn't
        // swallow the touch, so tapping a different row still does its own
        // thing (e.g. navigates) on top of closing the old one.
        onTouchStart={(e) => {
          if (!swipeOpenPath) return;
          const target = e.target as Element;
          if (!target.closest?.(`[data-swipe-path="${swipeOpenPath}"]`)) {
            setSwipeOpenPath(null);
          }
        }}
      >
        {creatingFolderIn === "" && <NewFolderInput depth={0} />}
        <NoteIconsProvider owner={owner} repo={repo} gitRef={gitRef}>
          {visible.map((node, i) => (
            <TreeItem key={node.path} node={node} depth={0} index={i} />
          ))}
        </NoteIconsProvider>
        {/* The workspace's own "+", for what goes at the top level: after the
            last row, where a list is added to — a bordered bar the width of
            the tree, the "+" in its middle. Folders carry their own. */}
        {!readOnly && onCompose && (
          <li>
            <button
              type="button"
              aria-label={t("tree.addAtRoot")}
              title={t("tree.addAtRoot")}
              onClick={() => onCompose("")}
              className="wsd-root-add mt-1 flex w-full items-center justify-center rounded-lg border border-line-strong/80 py-3 text-ink-faint transition-[background-color,border-color,color,scale] hover:border-zinc-400/70 hover:bg-zinc-200/40 hover:text-ink-label active:scale-[0.98] md:py-1 md:touch:min-h-11 dark:hover:border-zinc-500 dark:hover:bg-zinc-800/50"
            >
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true">
                <path d="M12 5v14M5 12h14" />
              </svg>
            </button>
          </li>
        )}
      </ul>

      {contextMenu && (
        <PopupMenu
          label={t("tree.actionsFor", { name: contextMenu.node.name })}
          items={contextMenuItems(
            contextMenu.node,
            handleContextAction,
            t,
            archiveFolder,
            !!onCompose,
            publishRules,
          )}
          onClose={() => setContextMenu(null)}
        />
      )}

      {confirm && (
        <ConfirmDialog
          title={confirm.title}
          message={confirm.message}
          confirmLabel={confirm.confirmLabel}
          onConfirm={confirm.onConfirm}
          onCancel={() => setConfirm(null)}
        />
      )}

      {moveDialogOpen && (
        <MoveDialog
          count={selected.size}
          folders={folderPaths(nodes)}
          onConfirm={submitBulkMove}
          onCancel={() => setMoveDialogOpen(false)}
        />
      )}

      {movingNode && (
        <FolderPicker
          title={t("tree.move.title", {
            name: movingNode.name.replace(/\.md$/i, ""),
          })}
          choices={moveDestinations(
            movingNode.path,
            movingNode.type === "dir",
            nodes,
          ).map(({ path, blocked }) => ({
            path,
            disabledReason: blocked
              ? t(
                  blocked === "current"
                    ? "tree.move.currentFolder"
                    : "tree.move.ownSubtree",
                )
              : undefined,
          }))}
          onPick={(target) => {
            const node = movingNode;
            setMovingNode(null);
            moveOne(node.path, node.type === "dir", target);
          }}
          onCancel={() => setMovingNode(null)}
        />
      )}

    </TreeCtx.Provider>
  );
}

export { RowAddButton } from "@/components/file-tree/tree-item";
