"use client";

import type { PropertyKeySpec } from "@/lib/markdown/meta-keys";
import type { PopupMenuItem } from "@/components/popup-menu";
import type { ToolbarItem } from "@/components/toolbar-items-context";
import { createContext, useContext, type ReactNode } from "react";

import type { HistoryLayout, SearchSort, UntitledNameSource } from "@/lib/workspace/settings-types";

// What the shell offers to the note rendered inside it: somewhere to put header
// actions, control of the mobile FAB, and the handful of settings the note view
// needs to read. The shell provides it; `NoteView` consumes it.
//
// It lives here rather than in `workspace-shell.tsx` so consuming the context
// doesn't mean importing the shell. `note-view.tsx` needed one hook from that
// module and got a 2,700-line dependency, forming a cycle
// (shell -> note-view -> shell) that neither file could be lifted out of (#468).

/** An override for the mobile FAB — see `setFabAction`. */
export type FabAction = {
  icon: ReactNode;
  label: string;
  onClick: () => void;
  disabled?: boolean;
  /** Tinted, as the mode button is while a note is being edited. */
  active?: boolean;
};

export type HeaderSlotContextValue = {
  /**
   * The open note's own controls — Export, Save (the read/edit switch is the
   * FAB's) — as data rather than as markup, so the row that draws them is the
   * same component that draws the arranged one beside it (sidebar-toolbar.tsx)
   * and the two cannot drift apart in shape. Null when no note is open.
   */
  setActions: (items: ToolbarItem[] | null) => void;
  /**
   * Sets the browser page title to the open note's path ("breadcrumb"). Pass
   * null to restore the default title. There is no on-screen breadcrumb bar —
   * the path lives in the document title (and thus the browser tab).
   */
  setTitle: (title: string | null) => void;
  /**
   * Whether the note's own bottom toolbar (read/edit toggle) is currently
   * shown — the mobile FAB hides in sync with it, scrolling down together.
   * Defaults to true; the note view only calls this while one is open.
   */
  setContentToolbarVisible: (visible: boolean) => void;
  /**
   * Whether a note is currently rendering that bottom toolbar at all — the
   * FAB sits higher to clear it when true, and at its normal spot otherwise
   * (the workspace root has no such toolbar).
   */
  setContentToolbarPresent: (present: boolean) => void;
  /**
   * Repurposes the FAB while a note is open — it becomes the note's read/edit
   * switch (same position, same shrink/hide-with-scroll behaviour) instead of
   * "compose a new note", and compose moves into the note's own pill. Pass
   * null to restore the default compose action.
   */
  setFabAction: (action: FabAction | null) => void;
  /** Open the "new note" menu the FAB opens when no note has taken it over. */
  openCompose: () => void;
  /** Switch the CSS theme, as picking one in Settings does (and save it). */
  chooseCssTheme: (slug: string) => void;
  /** The CSS theme in use, by slug. */
  cssTheme: string;
  /** Open the search palette (⌘K) — used by the note view's pull-to-search. */
  openSearch: () => void;
  /** Go to the workspace's home — the phone's note toolbar carries it. */
  openHome?: () => void;
  /** Open the workspace's graph view — on the phone's note toolbar too. */
  openGraph?: () => void;
  /**
   * True for a public read-only viewer (no write access). The note view uses
   * it to stay in read mode and hide editing affordances; server routes are
   * the real guard.
   */
  readOnly: boolean;
  /** Autosave commit interval (ms), from Settings → Files. */
  autosaveDelayMs: number;
  /** Format for a note save's commit message. Empty keeps the built-in one. */
  commitMessageFormat: string;
  /** How dates are written on screen. Empty means the reader's locale. */
  dateFormat: string;
  /** Whether an explicit Save also leaves edit mode. */
  readAfterSave: boolean;
  /** The daily-note path format (Settings → Beta), for `@` dates in the editor. */
  dailyNotePath?: string;
  /** Markdown features this workspace switches off (settings.json). */
  disabledMarkdownFeatures: readonly string[];
  /** The keys a note's properties panel offers, from Settings → Properties. */
  propertyKeys: readonly PropertyKeySpec[];
  /** How the version history lays out, from Settings → Editing & saving. */
  historyLayout: HistoryLayout;
  /** Change it from the history itself; the same setting, saved the same way. */
  setHistoryLayout: (layout: HistoryLayout) => void;
  /** Search sort, from Settings → Files. Orders the editor's note suggestions. */
  searchSort: SearchSort;
  /** What names a note saved with a blank title, from Settings → Files. */
  untitledName: UntitledNameSource;
  /**
   * Where an image attachment goes, from Settings → Files. The raw setting,
   * not a resolved path: empty means "beside the note", and only the note
   * knows which folder that is.
   */
  attachmentFolder: string;
  /** Where quick capture puts notes (Settings → Folders); "" is the root. */
  captureFolder: string;
  /** Beta features are on (Settings → Beta): ```dataview blocks render. */
  beta: boolean;
  /**
   * The signed-in GitHub login, or null (the local workspace, or unknown).
   * The note's presence row (components/note-presence.tsx) leaves this
   * account out of "who else is here".
   */
  githubLogin?: string | null;
  /**
   * The file tree's actions menu for a note (rename, move, copy, archive,
   * delete), for a note listed outside the tree. Empty where there is no tree
   * to act through, or it is read-only.
   */
  noteMenuItems?: (path: string) => PopupMenuItem[];
};

export const HeaderSlotContext = createContext<HeaderSlotContextValue | null>(null);

/** Null outside a workspace shell — e.g. the docs site renders notes without one. */
export function useHeaderSlot(): HeaderSlotContextValue | null {
  return useContext(HeaderSlotContext);
}
