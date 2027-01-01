"use client";

import { setNoteDrag } from "@/lib/workspace/note-panes";
import { loadableUrl } from "@/lib/workspace/local-media";
import Link from "next/link";
import { useSyncExternalStore, useRef } from "react";
import {
  CheckboxCheckedIcon,
  CheckboxIcon,
  FolderIcon,
  FolderOpenIcon,
  ImageFileIcon,
  KebabIcon,
  TrashIcon,
} from "@/components/file-tree-icons";
import { ChevronRightIcon } from "@/components/workspace-icons";
import { useT } from "@/components/i18n";
import { useImagePreview } from "@/components/image-preview";
import {
  ARMED_INPUT_CLASS,
  useDoubleEnterConfirm,
} from "@/components/use-double-enter-confirm";
import { assetUrl as backendAssetUrl } from "@/lib/workspace/file-api";
import { useSwipeReveal } from "@/components/use-swipe-reveal";
import { tapHaptic } from "@/lib/haptics";
import { buildNoteHref } from "@/lib/workspace/tree-utils";
import type { TreeNode } from "@/lib/workspace/tree";

import { NoteRowGlyph } from "@/components/file-tree/note-icons";
import { isFileDrag, useTreeCtx } from "@/components/file-tree/shared";

// ─── TreeItem ─────────────────────────────────────────────────────────────────

export function TreeItem({
  node,
  depth,
  index = 0,
}: {
  node: TreeNode;
  depth: number;
  index?: number;
}) {
  const {
    activePath,
    owner,
    repo,
    gitRef,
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
    readOnly,
    onCompose,
    folderIcon,
    selected,
    selectionActive,
    toggleSelected,
    selectRange,
    clearSelection,
  } = useTreeCtx();
  const imagePreview = useImagePreview();
  const coarsePointer = useCoarsePointer();
  const t = useT();
  // Swipe-to-delete (note rows only, but called unconditionally — hooks can't
  // follow this component's early returns for directory/image nodes).
  //
  // A right swipe opens, because left has to stay free: a left swipe that
  // starts on a row still needs to close the sidebar. That is the one thing
  // here that departs from the iOS convention, and it costs nothing on its
  // own — but the delete button has to be mirrored to match. The row slides
  // the way your finger goes, right, and the button is revealed on the left
  // it slides away from. Keeping the button on the right (where the
  // convention puts it, because there you swipe left) while swiping right
  // would move the row *against* the finger, which is the combination that
  // actually reads as broken.
  const isSwipeOpen = !readOnly && swipeOpenPath === node.path;
  // The delete button the swipe uncovers; the gesture draws it under the
  // finger (components/use-swipe-reveal.ts).
  const swipeActionRef = useRef<HTMLButtonElement | null>(null);
  const swipeReveal = useSwipeReveal(
    isSwipeOpen,
    () => setSwipeOpenPath(null),
    () => {
      if (!readOnly) setSwipeOpenPath(node.path);
    },
    {
      action: swipeActionRef,
      // Swiped all the way across: straight to the delete confirmation.
      onFullSwipe: readOnly ? undefined : () => handleContextAction("delete-file", node),
    },
  );
  // Rename applies on a second Enter; the first arms the field (see the hook).
  const rename = useDoubleEnterConfirm(
    () => submitRename(node),
    cancelRename,
    renamingPath === node.path,
  );

  const indent = { paddingLeft: `${depth * 12 + 8}px` };
  const open = node.type === "dir" && openDirs.has(node.path);

  // Stagger each row's entrance so an opening folder's contents fan in.
  const enterStyle = {
    animationDelay: `${Math.min(index, 12) * 25}ms`,
  } as const;

  const isRenaming = renamingPath === node.path;

  // Right-click (desktop) opens the actions menu. On touch devices the browser
  // also fires its own native `contextmenu` around the same hold duration — we
  // only suppress that one here; the touch route to the menu is the custom
  // hold-then-menu gesture in use-long-press-menu.ts, not this event.
  function handleContextMenu(e: React.MouseEvent) {
    e.preventDefault();
    if (
      typeof window !== "undefined" &&
      window.matchMedia("(pointer: coarse)").matches
    ) {
      return;
    }
    openContextMenu(node);
  }

  // The ⋯ (kebab) button opens the same (centered) actions menu. Replaces the
  // old long-press gesture; stops the click from navigating/toggling the row.
  function openKebab(e: React.MouseEvent) {
    e.preventDefault();
    e.stopPropagation();
    openContextMenu(node);
  }

  // What a modified click on a row means:
  //
  //   ⌘/Ctrl-click on a folder   open it and everything under it
  //   Shift-click                 select, ranging from the last row touched
  //   plain click, mid-selection  clear the selection, and nothing else
  //
  // The last one skips the click's own effect (navigate, toggle open), which
  // is the "click away to deselect" a file browser trains you to expect.
  //
  // ⌘/Ctrl used to toggle one row in the selection. It expands instead, and
  // multi-select is Shift's alone: Shift-click with nothing selected takes the
  // row it lands on, which brings up the row checkboxes, and those toggle one
  // at a time from there. On a file row ⌘/Ctrl is not claimed at all, so it
  // keeps the browser's own meaning and opens the note in a new tab.
  //
  // Returns whether it claimed the click, so the caller can fall back to the
  // row's normal behaviour otherwise.
  const isSelected = selected.has(node.path);
  function handleSelectClick(e: React.MouseEvent): boolean {
    if (e.metaKey || e.ctrlKey) {
      if (node.type !== "dir") return false;
      e.preventDefault();
      expandSubtree(node.path);
      return true;
    }
    if (readOnly) return false;
    if (e.shiftKey) {
      e.preventDefault();
      selectRange(node.path);
      return true;
    }
    if (selectionActive) {
      e.preventDefault();
      clearSelection();
      return true;
    }
    return false;
  }

  if (node.type === "dir") {
    const isDropTarget =
      dropTargetPath === node.path || externalDropTarget === node.path;
    const isDragging = draggedPath === node.path;
    return (
      <li className="workspace-tree-enter" style={enterStyle} data-pending={node.pending || undefined}>
        <details
          open={open}
          onToggle={(e) => {
            const next = (e.currentTarget as HTMLDetailsElement).open;
            setDirOpen(node.path, next);
          }}
        >
          <summary
            style={{ ...indent, WebkitTouchCallout: "none" } as object}
            className={[
              "group flex w-full cursor-pointer list-none items-center rounded-md pr-2 py-3.5 md:py-1 md:touch:min-h-11",
              "select-none text-ink-soft transition-colors hover:bg-fill/60",
              "[&::-webkit-details-marker]:hidden",
              isDragging ? "opacity-40" : "",
              isSelected
                ? "bg-blue-100/70 dark:bg-blue-900/30"
                : isDropTarget
                  ? "bg-blue-100/70 ring-1 ring-blue-400/60 dark:bg-blue-900/40"
                  : "",
            ]
              .join(" ")
              .trim()}
            {...longPress.rowProps(node.path, true)}
            draggable={!readOnly}
            onClick={handleSelectClick}
            onDragStart={(e) => {
              e.stopPropagation();
              setDraggedPath(node.path);
              setDraggedIsDir(true);
            }}
            onDragEnd={() => {
              setDraggedPath(null);
              setDraggedIsDir(false);
              setDropTargetPath(null);
            }}
            onDragOver={(e) => {
              // OS-file drag: this folder is the destination. Claim it (and
              // stop the root <ul> from also lighting up as "root").
              if (isFileDrag(e)) {
                e.stopPropagation();
                if (readOnly) return;
                e.preventDefault();
                e.dataTransfer.dropEffect = "copy";
                if (externalDropTarget !== node.path) {
                  setExternalDropTarget(node.path);
                }
                return;
              }
              // Swallow the event either way; only a valid target accepts the
              // drop (no preventDefault → the browser shows "not allowed").
              e.stopPropagation();
              if (!isValidDropTarget(node.path)) return;
              e.preventDefault();
              setDropTargetPath(node.path);
            }}
            onDragLeave={(e) => {
              const related = e.relatedTarget as Node | null;
              if (related && e.currentTarget.contains(related)) return;
              e.stopPropagation();
              setDropTargetPath(null);
              if (externalDropTarget === node.path) setExternalDropTarget(null);
            }}
            onDrop={(e) => {
              if (isFileDrag(e)) {
                e.preventDefault();
                e.stopPropagation();
                setExternalDropTarget(null);
                handleExternalDrop(node.path, e.dataTransfer.files);
                return;
              }
              e.preventDefault();
              e.stopPropagation();
              handleDrop(node.path);
            }}
            onContextMenu={handleContextMenu}
          >
            <span className="flex min-w-0 flex-1 items-center gap-1.5">
              {selectionActive && !readOnly && (
                <RowCheckbox
                  checked={isSelected}
                  onToggle={() => toggleSelected(node.path)}
                />
              )}
              {folderIcon === "chevron" ? (
                // A disclosure chevron says the same thing as an open/shut
                // folder — it just says it by pointing. It turns to face down
                // when the folder is open, so the rotation carries the state
                // rather than a second glyph.
                <ChevronRightIcon
                  className={`h-3.5 w-3.5 shrink-0 transition-transform ${
                    open ? "rotate-90" : ""
                  } ${isDropTarget ? "text-blue-500" : "text-ink-muted"}`}
                />
              ) : isDropTarget ? (
                <FolderOpenIcon className="shrink-0 text-blue-500" />
              ) : open ? (
                <FolderOpenIcon className="shrink-0 text-ink-muted" />
              ) : (
                <FolderIcon className="shrink-0 text-ink-muted" />
              )}
              {isRenaming ? (
                <input
                  autoFocus
                  value={renameValue}
                  title="Press Enter twice to apply"
                  onChange={(e) => {
                    setRenameValue(e.target.value);
                    rename.disarm();
                  }}
                  onKeyDown={rename.onKeyDown}
                  onBlur={() => submitRename(node)}
                  // Stop click/mousedown from bubbling so it doesn't toggle the
                  // wrapping <details> while the user edits the folder name.
                  onClick={(e) => e.stopPropagation()}
                  onMouseDown={(e) => e.stopPropagation()}
                  className={[
                    "min-w-0 flex-1 rounded-md border border-blue-400 bg-surface-raised px-2 py-0.5 text-base leading-snug text-ink outline-none md:px-1 md:py-0 md:text-xs",
                    rename.armed ? ARMED_INPUT_CLASS : "",
                  ]
                    .join(" ")
                    .trim()}
                />
              ) : (
                <span className="truncate text-base md:text-sm">{node.name}</span>
              )}
            </span>
            {!isRenaming && !readOnly && onCompose && (
              <RowAddButton
                label={t("tree.addIn", { name: node.name })}
                onAdd={() => onCompose(node.path)}
                // Always there on a touch screen: it is the one way to make a
                // page or a folder, and a phone has no hover to find it with.
                // With a pointer, only while hovering — never just because
                // the folder is open.
                revealed={coarsePointer}
              />
            )}
            {!isRenaming && !readOnly && (
              <RowMenuButton node={node} onOpen={openKebab} revealed={coarsePointer} />
            )}
          </summary>
          <ul
            className="relative"
            // A drop anywhere inside an open folder's contents (e.g. onto one
            // of its notes, or the empty space below its last child) belongs
            // to that folder. Nested subfolders claim their own region first
            // via the summary handler's stopPropagation — and this has to
            // stop the event here too (not just for a file drag): a note row
            // has no drag handler of its own, so without this an internal
            // drag hovering it, or the gap under it, would otherwise keep
            // bubbling straight past every ancestor folder up to the tree's
            // root <ul> and silently register as "move to root".
            onDragOver={(e) => {
              if (isFileDrag(e)) {
                if (readOnly) return;
                e.stopPropagation();
                e.preventDefault();
                e.dataTransfer.dropEffect = "copy";
                if (externalDropTarget !== node.path) {
                  setExternalDropTarget(node.path);
                }
                return;
              }
              e.stopPropagation();
              if (!isValidDropTarget(node.path)) return;
              e.preventDefault();
              setDropTargetPath(node.path);
            }}
            onDragLeave={(e) => {
              const related = e.relatedTarget as Node | null;
              if (related && e.currentTarget.contains(related)) return;
              e.stopPropagation();
              setDropTargetPath(null);
              if (externalDropTarget === node.path) setExternalDropTarget(null);
            }}
            onDrop={(e) => {
              if (isFileDrag(e)) {
                e.preventDefault();
                e.stopPropagation();
                setExternalDropTarget(null);
                handleExternalDrop(node.path, e.dataTransfer.files);
                return;
              }
              e.preventDefault();
              e.stopPropagation();
              handleDrop(node.path);
            }}
          >
            <span
              aria-hidden="true"
              className="pointer-events-none absolute top-0 bottom-1 w-px bg-zinc-200 dark:bg-zinc-700"
              style={{ left: `${depth * 12 + 15}px` }}
            />
            {creatingFolderIn === node.path && (
              <NewFolderInput depth={depth + 1} />
            )}
            {node.children.map((child, i) => (
              <TreeItem
                key={child.path}
                node={child}
                depth={depth + 1}
                index={i}
              />
            ))}
          </ul>
        </details>
      </li>
    );
  }

  // Image node. Tapping opens the lightbox preview (or, outside a preview
  // provider, the asset in a new tab). Rename/delete are available via the ⋯
  // menu (touch) or right-click (desktop), same as notes. Shown only when the
  // "Show images" setting is on (filterNodes gates it).
  if (node.isImage) {
    // Images only reach the tree on a backend that stores them.
    const assetUrl = backendAssetUrl(owner, repo, gitRef, node.path) ?? "";
    const rowClass =
      "flex min-w-0 flex-1 items-center gap-1.5 py-2.5 text-left text-ink-muted md:py-1 md:touch:min-h-11";
    return (
      <li className="workspace-tree-enter" style={enterStyle} data-pending={node.pending || undefined}>
        <div
          style={{ ...indent, WebkitTouchCallout: "none" } as object}
          className={[
            "group flex w-full items-center rounded-md pr-2 select-none transition-colors",
            isSelected
              ? "bg-blue-100/70 dark:bg-blue-900/30"
              : "hover:bg-fill/60",
          ]
            .join(" ")
            .trim()}
          onContextMenu={handleContextMenu}
        >
          {isRenaming ? (
            <div className="flex min-w-0 flex-1 items-center gap-1.5 py-3.5 md:py-1 md:touch:min-h-11">
              <ImageFileIcon className="shrink-0 text-ink-quiet" />
              <input
                autoFocus
                value={renameValue}
                title="Press Enter twice to apply"
                onChange={(e) => {
                  setRenameValue(e.target.value);
                  rename.disarm();
                }}
                onKeyDown={rename.onKeyDown}
                onBlur={() => submitRename(node)}
                className={[
                  "min-w-0 flex-1 rounded-md border border-blue-400 bg-surface-raised px-2 py-0.5 text-base leading-snug text-ink outline-none md:px-1 md:py-0 md:text-xs",
                  rename.armed ? ARMED_INPUT_CLASS : "",
                ]
                  .join(" ")
                  .trim()}
              />
            </div>
          ) : imagePreview ? (
            <button
              type="button"
              onClick={(e) => {
                if (handleSelectClick(e)) return;
                // A local image is bytes in this browser, not a URL.
                void loadableUrl(assetUrl).then((url) => {
                  if (url) imagePreview.preview(url, node.name);
                });
                onNavigate?.();
              }}
              className={rowClass}
              title={node.name}
            >
              {selectionActive && !readOnly && (
                <RowCheckbox
                  checked={isSelected}
                  onToggle={() => toggleSelected(node.path)}
                />
              )}
              <ImageFileIcon className="shrink-0 text-ink-quiet" />
              <span className="truncate">{node.name}</span>
            </button>
          ) : (
            <a
              href={assetUrl}
              target="_blank"
              rel="noopener noreferrer"
              onClick={(e) => {
                handleSelectClick(e);
              }}
              className={rowClass}
              title={node.name}
            >
              {selectionActive && !readOnly && (
                <RowCheckbox
                  checked={isSelected}
                  onToggle={() => toggleSelected(node.path)}
                />
              )}
              <ImageFileIcon className="shrink-0 text-ink-quiet" />
              <span className="truncate">{node.name}</span>
            </a>
          )}
          {!isRenaming && !readOnly && (
            <RowMenuButton node={node} onOpen={openKebab} revealed={coarsePointer} />
          )}
        </div>
      </li>
    );
  }

  // file node
  const href = buildNoteHref(owner, repo, node.path);
  const isActive = node.path === activePath;
  const isDragging = draggedPath === node.path;
  const displayName = node.name.replace(/\.md$/i, "");
  const rowLongPressProps = longPress.rowProps(node.path, false);

  return (
    <li className="workspace-tree-enter" style={enterStyle} data-pending={node.pending || undefined}>
      <div className="flex w-full items-stretch">
      {!readOnly && (
        <button
          ref={swipeActionRef}
          type="button"
          // Marked as part of the swipe-open row (not just its sibling) so the
          // <ul>'s outside-tap-closes handler doesn't treat tapping this
          // button itself as "outside" and close it out from under the tap.
          data-swipe-path={node.path}
          aria-label={t("tree.delete")}
          tabIndex={isSwipeOpen ? 0 : -1}
          onClick={() => {
            tapHaptic();
            setSwipeOpenPath(null);
            handleContextAction("delete-file", node);
          }}
          // A real (non-overlapping) flex child that grows from 0, rather
          // than an absolutely-positioned button the row slides over — that
          // depended on the row's background staying perfectly opaque and
          // corner-radius-matched to avoid showing through underneath.
          style={{ width: isSwipeOpen ? 80 : 0 }}
          className="flex shrink-0 items-center justify-center overflow-hidden rounded-md bg-red-600 text-white transition-[width] duration-300 ease-[cubic-bezier(0.34,1.56,0.64,1)]"
        >
          {/* The icon arrives as the button opens — turned, small and faint
              while it is still being uncovered, upright once it is all there. */}
          <span
            className={`inline-flex transition-[scale,rotate,opacity] duration-300 ease-[cubic-bezier(0.34,1.56,0.64,1)] ${
              isSwipeOpen ? "scale-100 rotate-0 opacity-100" : "scale-50 -rotate-[25deg] opacity-0"
            }`}
          >
            <TrashIcon />
          </span>
        </button>
      )}
      <div
        data-swipe-path={node.path}
        style={{ ...indent, WebkitTouchCallout: "none" } as object}
        className={[
          "group relative flex min-w-0 flex-1 items-center rounded-md pr-2 select-none transition-colors",
          isDragging ? "opacity-40" : "",
          isSelected
            ? "bg-blue-100/70 dark:bg-blue-900/30"
            : isActive
              ? "bg-blue-100/70 dark:bg-blue-900/40"
              : "hover:bg-fill/60",
        ]
          .join(" ")
          .trim()}
        // A note row is a destination too — meaning the folder it sits in. That
        // makes a touch drag forgiving (no need to hit the folder header), and
        // dropping onto a sibling is a same-folder move, which does nothing.
        {...rowLongPressProps}
        onTouchStart={(e) => {
          rowLongPressProps.onTouchStart(e);
          swipeReveal.onTouchStart(e);
        }}
        onTouchMove={swipeReveal.onTouchMove}
        onTouchEnd={swipeReveal.onTouchEnd}
        onTouchCancel={swipeReveal.onTouchCancel}
        draggable={!readOnly}
        onDragStart={() => {
          setDraggedPath(node.path);
          setDraggedIsDir(false);
          // …or to a pane of the window (components/note-panes.tsx).
          setTimeout(() => setNoteDrag({ path: node.path, from: null }), 0);
        }}
        onDragEnd={() => {
          setTimeout(() => setNoteDrag(null), 0);
          setDraggedPath(null);
          setDropTargetPath(null);
        }}
        onContextMenu={handleContextMenu}
      >
        {isRenaming ? (
          <div className="flex min-w-0 flex-1 items-center gap-1.5 py-3.5 md:py-1 md:touch:min-h-11">
            <NoteRowGlyph path={node.path} />
            <input
              autoFocus
              value={renameValue}
              title="Press Enter twice to apply"
              onChange={(e) => {
                setRenameValue(e.target.value);
                rename.disarm();
              }}
              onKeyDown={rename.onKeyDown}
              onBlur={() => submitRename(node)}
              className={[
                "min-w-0 flex-1 rounded-md border border-blue-400 bg-surface-raised px-2 py-0.5 text-base leading-snug text-ink outline-none md:px-1 md:py-0 md:text-xs",
                rename.armed ? ARMED_INPUT_CLASS : "",
              ]
                .join(" ")
                .trim()}
            />
          </div>
        ) : (
          <Link
            href={href}
            transitionTypes={["nav-forward"]}
            onClick={(e) => {
              if (isSwipeOpen) {
                e.preventDefault();
                setSwipeOpenPath(null);
                return;
              }
              if (handleSelectClick(e)) return;
              // ⌘/Ctrl-click opens the note in a new tab, so this view is not
              // navigating anywhere — don't run the "we moved" side effect
              // (which closes the sidebar) for a tab the user hasn't gone to.
              if (e.metaKey || e.ctrlKey) return;
              onNavigate?.();
            }}
            className={[
              "flex min-w-0 flex-1 items-center gap-1.5 py-3.5 md:py-1 md:touch:min-h-11",
              isActive
                ? "font-medium text-blue-900 dark:text-blue-100"
                : "text-ink-soft",
            ].join(" ")}
            title={displayName}
          >
            {selectionActive && !readOnly && (
              <RowCheckbox
                checked={isSelected}
                onToggle={() => toggleSelected(node.path)}
              />
            )}
            <NoteRowGlyph path={node.path} />
            <span className="truncate">{displayName}</span>
          </Link>
        )}
        {!isRenaming && !readOnly && (
          <RowMenuButton node={node} onOpen={openKebab} revealed={isActive && coarsePointer} />
        )}
      </div>
      </div>
    </li>
  );
}

// ─── RowMenuButton ────────────────────────────────────────────────────────────

// True on touch devices (no hover). Image rows have no "active" state to pin
// their ⋯ button to, so they reveal it whenever the pointer is coarse — keeping
// rename/delete reachable on mobile — while staying hover-only on desktop.
export const COARSE_QUERY = "(pointer: coarse)";
export function useCoarsePointer(): boolean {
  return useSyncExternalStore(
    (onChange) => {
      if (typeof window === "undefined") return () => {};
      const mq = window.matchMedia(COARSE_QUERY);
      mq.addEventListener("change", onChange);
      return () => mq.removeEventListener("change", onChange);
    },
    () => window.matchMedia(COARSE_QUERY).matches,
    () => false,
  );
}

// The ⋯ button on a tree row that opens the actions menu (replaces long-press).
// `revealed` keeps it visible on the active file / open folder — the only place
// it shows on touch (no hover); on desktop it also appears on row hover / focus.
export function RowMenuButton({
  node,
  onOpen,
  revealed,
}: {
  node: TreeNode;
  onOpen: (e: React.MouseEvent) => void;
  revealed: boolean;
}) {
  const t = useT();
  return (
    <button
      type="button"
      aria-label={t("tree.actionsFor", { name: node.name })}
      onClick={onOpen}
      onMouseDown={(e) => e.stopPropagation()}
      draggable={false}
      onDragStart={(e) => {
        e.preventDefault();
        e.stopPropagation();
      }}
      className={[
        // A 20px box with a 44px tap target, rather than a 44px box.
        //
        // A folder row puts its own padding on the <summary> that *contains*
        // this button, so whatever the button measures is what the row
        // measures. A note row puts it on a sibling, so the button never shows
        // there. That asymmetry made folders taller than notes by however big
        // this button was: 2px on a mouse, and 20px on a phone, where
        // `min-h-11` made it 44px against a 24px line of text and every folder
        // row came out 72px against a note's 52px.
        //
        // The tap target is still 44px; it is just not part of the layout any
        // more. The pseudo-element spreads 12px past a 20px box in each
        // direction, which is 44, and stays inside the row's own 52px — so it
        // cannot take a tap meant for the row above or below.
        "relative grid h-5 w-5 shrink-0 place-items-center rounded text-ink-quiet transition-opacity hover:bg-zinc-200/70 hover:text-ink-label dark:hover:bg-zinc-700/70",
        "touch:after:absolute touch:after:-inset-3 touch:after:content-['']",
        revealed
          ? "opacity-100"
          : "opacity-0 focus-visible:opacity-100 md:group-hover:opacity-100",
      ].join(" ")}
    >
      <KebabIcon />
    </button>
  );
}

/**
 * The "+" beside a folder's "⋯": what can be made in this folder — a page, a
 * folder, today's note… — in the creation sheet the shell opens. The same box
 * and reveal as the "⋯" beside it, so the two read as one pair of controls.
 */
export function RowAddButton({
  label,
  onAdd,
  revealed,
}: {
  label: string;
  onAdd: () => void;
  revealed: boolean;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      aria-haspopup="dialog"
      onClick={(e) => {
        // Inside the folder's <summary>: a click here must not also open or
        // close the folder.
        e.preventDefault();
        e.stopPropagation();
        onAdd();
      }}
      onMouseDown={(e) => e.stopPropagation()}
      draggable={false}
      onDragStart={(e) => {
        e.preventDefault();
        e.stopPropagation();
      }}
      className={[
        // Above the "⋯" beside it: that button's touch target reaches out
        // 12px on every side, and from the right it would take taps meant
        // for this one. This one reaches out on the left instead.
        "wsd-row-add relative z-[1] grid h-5 w-5 shrink-0 place-items-center rounded text-ink-quiet transition-[opacity,background-color,color,scale] hover:bg-zinc-200/70 hover:text-ink-label active:scale-90 dark:hover:bg-zinc-700/70",
        "touch:after:absolute touch:after:-inset-y-3 touch:after:-left-3 touch:after:right-0 touch:after:content-['']",
        revealed
          ? "opacity-100"
          : "opacity-0 focus-visible:opacity-100 md:group-hover:opacity-100",
      ].join(" ")}
    >
      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true">
        <path d="M12 5v14M5 12h14" />
      </svg>
    </button>
  );
}

// A row's selection checkbox — shown at the head of every row once any
// selection is active, so a tap toggles that row without needing ⌘/Ctrl or
// Shift (the only way to reach multi-select on touch, where those don't
// exist). Stops the click before it reaches the row underneath: toggling
// shouldn't also fire that row's navigate/toggle-open handler.
export function RowCheckbox({
  checked,
  onToggle,
}: {
  checked: boolean;
  onToggle: () => void;
}) {
  return (
    <button
      type="button"
      role="checkbox"
      aria-checked={checked}
      onClick={(e) => {
        e.preventDefault();
        e.stopPropagation();
        onToggle();
      }}
      onMouseDown={(e) => e.stopPropagation()}
      draggable={false}
      onDragStart={(e) => {
        e.preventDefault();
        e.stopPropagation();
      }}
      className="shrink-0 rounded p-0.5 text-ink-quiet hover:text-ink-detail"
    >
      {checked ? (
        <CheckboxCheckedIcon className="text-blue-600 dark:text-blue-400" />
      ) : (
        <CheckboxIcon />
      )}
    </button>
  );
}

// ─── NewFolderInput ───────────────────────────────────────────────────────────

// Inline row for naming a folder about to be created. Rendered nested under the
// parent folder (or at the tree root for `creatingFolderIn === ""`). Reads its
// state from the tree context so both placements share one input.
export function NewFolderInput({ depth }: { depth: number }) {
  const { newFolderName, setNewFolderName, submitNewFolder, cancelNewFolder } =
    useTreeCtx();
  // Creating a folder commits on a second Enter too, so an IME confirmation
  // Enter can't create a half-typed folder name.
  const confirm = useDoubleEnterConfirm(submitNewFolder, cancelNewFolder);
  return (
    <li>
      <div
        style={{ paddingLeft: `${depth * 12 + 8}px` }}
        className="flex items-center gap-1.5 rounded-md pr-2 py-1.5 md:touch:min-h-11"
      >
        <FolderIcon className="shrink-0 text-ink-muted" />
        <input
          autoFocus
          value={newFolderName}
          placeholder="Folder name"
          title="Press Enter twice to apply"
          onChange={(e) => {
            setNewFolderName(e.target.value);
            confirm.disarm();
          }}
          onKeyDown={confirm.onKeyDown}
          onBlur={() => submitNewFolder()}
          // Keep clicks off the wrapping <details> so typing doesn't toggle it.
          onClick={(e) => e.stopPropagation()}
          onMouseDown={(e) => e.stopPropagation()}
          className={[
            "min-w-0 flex-1 rounded-md border border-blue-400 bg-surface-raised px-1 py-0 text-xs text-ink outline-none",
            confirm.armed ? ARMED_INPUT_CLASS : "",
          ]
            .join(" ")
            .trim()}
        />
      </div>
    </li>
  );
}
