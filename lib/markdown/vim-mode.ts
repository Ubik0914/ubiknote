"use client";

// Vim key bindings for the editor (#871), off unless turned on.
//
// A preference of this device, not of the workspace: it is about the keyboard
// and the hands at it, like the font size, so it is kept in this browser and
// does not travel with the notes.
//
// Vim takes Escape for itself — it is how insert mode ends — so the editor's
// "Escape leaves editing" cannot work the same way here. The way out is
// Vim's own: `:w` saves, `:q` returns to reading, `:wq` and `:x` do both.
// ⌘S / Ctrl+S and the app's other shortcuts keep working in every mode.

import { Prec, type Extension } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { storageKey } from "@/lib/branding";
import { eventMatchesChord, type Chord } from "@/lib/axisnote/keybindings";

const KEY = storageKey("vimMode");
const EVENT = "wsd:vim-mode";

export function readVimMode(): boolean {
  try {
    return localStorage.getItem(KEY) === "true";
  } catch {
    return false;
  }
}

export function writeVimMode(on: boolean): void {
  try {
    localStorage.setItem(KEY, String(on));
  } catch {
    // Storage refused: the choice lasts for this page.
  }
  window.dispatchEvent(new CustomEvent(EVENT, { detail: on }));
}

export function onVimModeChange(listener: (on: boolean) => void): () => void {
  const handler = (e: Event) => listener((e as CustomEvent<boolean>).detail);
  const storage = (e: StorageEvent) => {
    if (e.key === KEY) listener(e.newValue === "true");
  };
  window.addEventListener(EVENT, handler);
  window.addEventListener("storage", storage);
  return () => {
    window.removeEventListener(EVENT, handler);
    window.removeEventListener("storage", storage);
  };
}

/** What `:w` and `:q` do for one editor. */
export type VimActions = { save: () => void; exit: () => void };

const actions = new WeakMap<EditorView, VimActions>();

/** Tells the `:w` / `:q` commands what this editor's save and exit are. */
export function registerVimActions(view: EditorView, a: VimActions): void {
  actions.set(view, a);
}

// The app's own shortcuts (⌘K/Ctrl+K, ⌘N/Ctrl+N, …), set by the workspace's
// shortcut hook (components/use-workspace-shortcuts.ts). Vim claims many Ctrl
// keys for itself — Ctrl+G, Ctrl+N — and stops them there. A chord the app
// binds is answered here, before Vim sees it, by the same action the app's
// own listener would run (which skips the event once it has been handled).
// One that had nothing to do (`false`) stays Vim's.
let passthrough: { chord: Chord; run: () => void | boolean }[] = [];

export function setVimPassthrough(bindings: { chord: Chord; run: () => void | boolean }[]): void {
  passthrough = bindings;
}

const appShortcutsFirst = Prec.highest(
  EditorView.domEventHandlers({
    keydown: (e) => {
      const hit = passthrough.find((b) => eventMatchesChord(e, b.chord));
      if (!hit || hit.run() === false) return false;
      e.preventDefault();
      return true;
    },
  }),
);

let exDefined = false;
let vimModule: typeof import("@replit/codemirror-vim") | null = null;

/**
 * The Vim extension, loaded on first use: most people never turn it on, and
 * it is not small. Resolves once, after which `vimExtension` is synchronous.
 */
export async function loadVim(): Promise<Extension> {
  if (!vimModule) vimModule = await import("@replit/codemirror-vim");
  const { Vim, vim } = vimModule;
  if (!exDefined) {
    exDefined = true;
    const run = (pick: (a: VimActions) => void[]) => (cm: { cm6: EditorView }) => {
      const a = actions.get(cm.cm6);
      if (a) pick(a);
    };
    Vim.defineEx("write", "w", run((a) => [a.save()]));
    Vim.defineEx("quit", "q", run((a) => [a.exit()]));
    Vim.defineEx("wq", "wq", run((a) => [a.save(), a.exit()]));
    Vim.defineEx("xit", "x", run((a) => [a.save(), a.exit()]));
  }
  return [appShortcutsFirst, vim({ status: true })];
}
