"use client";

import { setVimPassthrough } from "@/lib/markdown/vim-mode";
import { useRouter } from "next/navigation";
import { useEffect, useRef, type Dispatch, type SetStateAction } from "react";

import {
  chordIsBare,
  eventMatchesChord,
  parseChord,
  type Chord,
  type KeybindingActionId,
  type AppKeybindings,
} from "@/lib/axisnote/keybindings";
import { runTabCommand } from "@/lib/workspace/note-tabs";
import { paneHost, paneOf } from "@/lib/workspace/pane-window";
import { workspaceRootHref } from "@/lib/workspace/workspace-ref";

type Toggle = Dispatch<SetStateAction<boolean>>;

/**
 * Installs the workspace shell's global keyboard shortcuts. Originally extracted
 * from workspace-shell.tsx (#168) with hardcoded chords; the bindings now come
 * from the workspace's `.workspace-md/keybindings.json` (via the `keybindings` prop)
 * so every action can be rebound — see `lib/axisnote/keybindings.ts`.
 *
 * The Search-in-workspace action is provided by the shell as a plain callback and
 * read through a ref, so the listener only re-subscribes when the bindings or
 * the active workspace change, not on every render.
 */
export function useWorkspaceShortcuts({
  owner,
  repo,
  keybindings,
  setPaletteOpen,
  setSidebarOpen,
  setSettingsOpen,
  setAccountMenuOpen,
  setProfilesOpen,
  onSearchInWorkspace,
  onShowShortcuts,
  onOpenDailyNote,
  captureFolder,
}: {
  owner: string;
  repo: string;
  keybindings: AppKeybindings;
  setPaletteOpen: Toggle;
  setSidebarOpen: Toggle;
  setSettingsOpen: Toggle;
  setAccountMenuOpen: Toggle;
  setProfilesOpen: Toggle;
  onSearchInWorkspace: () => void;
  /**
   * `?` — show the keyboard shortcuts. A callback rather than a toggle: they
   * are a settings category now, so what this opens is the settings dialog on
   * that category, which is more than flipping a boolean.
   */
  onShowShortcuts: () => void;
  /**
   * Open (or start) today's note. A callback rather than a route, because
   * which path that is depends on the workspace's own format and on this
   * device's clock — see lib/workspace/daily-note.ts.
   */
  onOpenDailyNote: () => void;
  /** Folder quick capture files into (Settings → Files); "" for the workspace root. */
  captureFolder: string;
}) {
  const router = useRouter();
  const runRef = useRef<(action: KeybindingActionId) => void | boolean>(() => false);

  // This callback closes over the shell's sidebar state and changes every
  // render; route it through a ref so the listener effect doesn't re-subscribe.
  const tabHandlersRef = useRef({
    onSearchInWorkspace,
    onShowShortcuts,
    onOpenDailyNote,
  });
  useEffect(() => {
    tabHandlersRef.current = {
      onSearchInWorkspace,
      onShowShortcuts,
      onOpenDailyNote,
    };
  }, [onSearchInWorkspace, onShowShortcuts, onOpenDailyNote]);

  // Same reason: a settings change must not re-subscribe the key listener.
  const captureFolderRef = useRef(captureFolder);
  useEffect(() => {
    captureFolderRef.current = captureFolder;
  }, [captureFolder]);

  useEffect(() => {
    // `false` means there was nothing to do here: the key is left alone.
    const own: Record<KeybindingActionId, () => void | boolean> = {
      search: () => setPaletteOpen((v) => !v),
      // ⌘⇧F / Ctrl+⇧F: open the sidebar's Search view (read-only, never
      // touches editor/dirty state). ⌘F stays note-local find.
      "search-in-vault": () => tabHandlersRef.current.onSearchInWorkspace(),
      // Quick-capture a note: an empty, focused editor that autosaves; no name
      // prompt (the file is timestamped). Where it lands is Settings → Files →
      // クイックキャプチャ, defaulting to /Inbox.
      // workspaceRootHref resolves /local for the local workspace, so ⌘N works there
      // too (a hardcoded /workspace/… path sent it to a broken GitHub route).
      "new-note": () => {
        const folder = captureFolderRef.current;
        const query = folder ? `?inbox=1&folder=${encodeURIComponent(folder)}` : "?inbox=1";
        router.push(`${workspaceRootHref(owner, repo)}/new${query}`);
      },
      // ⌘⇧J: today's note, opened if it is there and started from the
      // template if it is not. Nothing is written by looking.
      "daily-note": () => tabHandlersRef.current.onOpenDailyNote(),
      "toggle-sidebar": () => setSidebarOpen((v) => !v),
      "previous-tab": () => runTabCommand("previous"),
      "next-tab": () => runTabCommand("next"),
      // A tab is a note, so a new one starts from choosing which.
      "new-tab": () => {
        if (!runTabCommand("new")) return false;
        setPaletteOpen(true);
      },
      "reopen-tab": () => runTabCommand("reopen"),
      // With no tab to close, ⌘W closes the window as it always has.
      "close-tab": () => runTabCommand("close"),
      // ⌘⇧M: the list of workspaces this browser can open — the local one and
      // each GitHub repository — so moving between them is one gesture.
      "switch-profile": () => setProfilesOpen((v) => !v),
      // ⌘, (PWA) / ⌘⇧, (browser tabs, where the browser owns ⌘,).
      "open-settings": () => setSettingsOpen((v) => !v),
      "shortcut-help": () => tabHandlersRef.current.onShowShortcuts(),
    };
    // Pressed in a pane, a shortcut is the window's: the palette, the sidebar
    // and the tabs are out there (components/note-panes.tsx).
    const pane = paneOf();
    const handlers =
      pane === null
        ? own
        : (Object.fromEntries(
            Object.keys(own).map((a) => {
              const action = a as KeybindingActionId;
              return [action, () => paneHost()?.run(pane, action)];
            }),
          ) as typeof own);
    runRef.current = (action) => own[action]();

    // Pre-parse the configured chords once per bindings change.
    const bound: { action: KeybindingActionId; chord: Chord }[] = [];
    for (const [action, chords] of Object.entries(keybindings)) {
      if (!(action in handlers)) continue;
      for (const raw of chords) {
        const chord = parseChord(raw);
        if (chord) bound.push({ action: action as KeybindingActionId, chord });
      }
    }

    // The same chords, kept from Vim when the editor uses it (lib/markdown/vim-mode.ts).
    setVimPassthrough(
      bound
        .filter((b) => !chordIsBare(b.chord))
        .map((b) => ({ chord: b.chord, run: () => handlers[b.action]() })),
    );

    function onKey(e: KeyboardEvent) {
      // Something closer to the key already acted on it (e.g. the editor).
      if (e.defaultPrevented) return;

      for (const { action, chord } of bound) {
        if (!eventMatchesChord(e, chord)) continue;
        // Modifier-less chords (like "?") must not steal plain typing.
        if (chordIsBare(chord)) {
          const el = document.activeElement as HTMLElement | null;
          const tag = el?.tagName;
          if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || el?.isContentEditable) {
            continue;
          }
        }
        if (handlers[action]() === false) continue;
        e.preventDefault();
        return;
      }

      if (e.key === "Escape") {
        setProfilesOpen((v) => { if (v) return false; return v; });
        setSettingsOpen((v) => { if (v) return false; return v; });
        setPaletteOpen((open) => {
          if (open) return false;
          // Esc deliberately leaves the sidebar open (by request); it only
          // dismisses the account menu when the palette didn't intercept Esc.
          setAccountMenuOpen((p) => (p ? false : p));
          return open;
        });
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [
    owner,
    repo,
    router,
    keybindings,
    setPaletteOpen,
    setSidebarOpen,
    setSettingsOpen,
    setAccountMenuOpen,
    setProfilesOpen,
  ]);

  /** Runs one as if its key had been pressed here. */
  return runRef;
}
