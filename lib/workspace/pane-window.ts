// The two sides of a pane (components/note-panes.tsx): the window, which has
// the sidebar, the tabs and the dialogs, and the frame in each pane, which is
// this same app showing one page. Both are this origin, so they call each
// other directly.

import type { KeybindingActionId } from "@/lib/axisnote/keybindings";
import type { TreeListener } from "@/lib/workspace/optimistic-tree";

const NAME = "wsd-pane:";

/** What the window does for its panes. `pane` is the frame's own name here,
 * which it keeps whichever pane it is shown in. */
export type PaneHost = {
  /** A pane's page is up in this frame, and again whenever its address changes. */
  report(pane: string, href: string): void;
  /** The note is drawn, or the page is one without a note. */
  ready(pane: string): void;
  /** Open out of sight, for when it is asked for. */
  spare(pane: string): boolean;
  title(pane: string, title: string): void;
  /** A keyboard shortcut of the app's pressed in a pane. */
  run(pane: string, action: KeybindingActionId): boolean | void;
  compose(pane: string): void;
  /** How far each note was scrolled, shared by every pane. */
  scrolled: Map<string, number>;
  treeListeners: Set<TreeListener>;
};

/** What a pane does for the window. */
export type PaneFrame = {
  go(href: string, replace: boolean): void;
  leave(): Promise<NoteLeft>;
  /** It is shown from now on. */
  wake(): void;
};

/** `ok` is false when what is written cannot be saved without being asked. */
export type NoteLeft = { ok: boolean; editing: boolean };

type PaneWindow = Window & { __wsdPaneHost?: PaneHost; __wsdPaneFrame?: PaneFrame };

export const frameName = (pane: string) => `${NAME}${pane}`;

/** The pane this window is in; null for an ordinary window and on the server. */
export function paneOf(): string | null {
  if (typeof window === "undefined" || window.parent === window) return null;
  return window.name.startsWith(NAME) ? window.name.slice(NAME.length) : null;
}

export function paneHost(): PaneHost | null {
  if (paneOf() === null) return null;
  try {
    return (window.parent as PaneWindow).__wsdPaneHost ?? null;
  } catch {
    return null;
  }
}

export function setPaneHost(host: PaneHost | null): void {
  (window as PaneWindow).__wsdPaneHost = host ?? undefined;
}

export function paneFrame(frame: HTMLIFrameElement | null | undefined): PaneFrame | null {
  try {
    return (frame?.contentWindow as PaneWindow | null | undefined)?.__wsdPaneFrame ?? null;
  } catch {
    return null;
  }
}

export function setPaneFrame(frame: PaneFrame | null): void {
  (window as PaneWindow).__wsdPaneFrame = frame ?? undefined;
}

// ── open out of sight ──────────────────────────────────────────────────────

let awake: boolean | null = null;
const wakeListeners = new Set<() => void>();

/** Is this window's page one that somebody can see? */
export function paneAwake(): boolean {
  if (typeof window === "undefined") return true;
  if (awake === null) {
    const pane = paneOf();
    awake = pane === null || !(paneHost()?.spare(pane) ?? false);
  }
  return awake;
}

export function wakePane(): void {
  if (paneAwake()) return;
  awake = true;
  for (const l of [...wakeListeners]) l();
}

export function onPaneWake(listener: () => void): () => void {
  wakeListeners.add(listener);
  return () => void wakeListeners.delete(listener);
}

/** Read the panes again, once what is written in them is saved: after a change
 * of settings, which a page reads as it opens. */
export function reloadPanes(): void {
  for (const w of otherPaneWindows()) {
    void (w as PaneWindow).__wsdPaneFrame?.leave().then(({ ok }) => {
      if (ok) w.location.reload();
    });
  }
}

/** The window and every pane in it, but for this one. */
export function otherPaneWindows(): Window[] {
  if (typeof window === "undefined") return [];
  const top = paneOf() === null ? window : window.parent;
  const all: Window[] = [top];
  for (let i = 0; i < top.frames.length; i++) {
    try {
      if (top.frames[i].name.startsWith(NAME)) all.push(top.frames[i]);
    } catch {
      // Another origin's frame: an embed in a note.
    }
  }
  return all.filter((w) => w !== window);
}

// ── leaving the open note ──────────────────────────────────────────────────

let leaver: (() => Promise<NoteLeft>) | null = null;

/** The open note says how it is saved before it is drawn somewhere else. */
export function setNoteLeaver(leave: (() => Promise<NoteLeft>) | null): void {
  leaver = leave;
}

export function leaveNote(): Promise<NoteLeft> {
  return leaver?.() ?? Promise.resolve({ ok: true, editing: false });
}
