"use client";

// The app's own window events, declared once.
//
// Using window events to let a deep component ask the shell for something —
// open the palette, reveal a line — is the right shape: it keeps the two sides
// from importing each other. What was missing is that the events themselves
// were never written down. Each name was a string literal repeated at the
// emitter and at the listener, the payload's shape was whatever the emitter
// happened to put in `detail`, and the listener cast it back by hand.
//
// Three costs, all of them silent:
//
//  - A typo emits into the void. `workspace:reveal-folder` currently has a
//    listener in workspace-shell and no emitter anywhere in the source; nothing
//    said so.
//  - The payload is a `CustomEvent<T>` cast at the listener, so a change at the
//    emitter type-checks fine and breaks at runtime.
//  - The names were split across three prefixes (`workspace:`, `websidian:`,
//    `local-workspace:`) with no rule saying which to use.
//
// Declaring the map below fixes all three: the name is a key, the payload is
// its type, and `emit`/`useWorkspaceEvent` are the only ways in and out (#474).

import { useEffect } from "react";

/**
 * Every app event, with the payload it carries. `void` means the event is a
 * bare signal with no detail.
 *
 * Adding one means adding a line here — which is also the list to read when
 * asking what a component can react to.
 */
export type WorkspaceEvents = {
  /** Open the ⌘K command palette. */
  "open-palette": void;
  /** Scroll the open note to a source line and put the cursor on it. */
  "reveal-line": { path: string; line: number };
  /**
   * Open the file tree and scroll a folder into view.
   *
   * Note: nothing in the app emits this today — only the shell listens. Left in
   * place rather than removed, since an external caller could be dispatching
   * it, but it is dead as far as this repository is concerned.
   */
  "reveal-folder": string;
  /** The local workspace's store changed; re-read the tree. */
  "store-changed": void;
  /** A custom theme was written (lib/workspace/custom-theme.ts): re-read it. */
  "custom-theme-saved": { name: string; slug: string };
  /**
   * A note is being opened from the notes board, from the card whose centre is
   * at this viewport point. The shell animates its content pane growing out of
   * it — see `useOpenFromCard`.
   */
  "note-open": { x: number; y: number };
  /** The home's per-device record changed: a view, a pin, the layout. */
  "home-changed": void;
  /**
   * Something was written to a GitHub workspace from this tab — a save, a new
   * note, a move, a delete. What shows a summary of the notes (the home's
   * counts, recent updates, activity) reads it again. The local workspace says
   * the same with "store-changed".
   */
  "workspace-write": { owner: string; repo: string; branch: string };
};

export type WorkspaceEventName = keyof WorkspaceEvents;

/**
 * One prefix for all of them. It was three (`workspace:`, `websidian:`,
 * `local-workspace:`) with no rule; a single namespace is one less thing to
 * decide, and one less thing to get wrong.
 */
const PREFIX = "workspace:";

function eventName(name: WorkspaceEventName): string {
  return `${PREFIX}${name}`;
}

/**
 * Fires an app event. A no-op during SSR, so a caller doesn't have to guard.
 *
 * `detail` is passed by reference — window events aren't structured-cloned —
 * so a payload may carry functions and live objects.
 */
export function emit<K extends WorkspaceEventName>(
  ...[name, detail]: WorkspaceEvents[K] extends void
    ? [name: K]
    : [name: K, detail: WorkspaceEvents[K]]
): void {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new CustomEvent(eventName(name), { detail }));
}

/**
 * Subscribes to an app event for the life of the component.
 *
 * The handler is read through a ref-free dependency on purpose: pass a stable
 * callback (or accept that re-subscribing on every render is cheap for a window
 * listener). Unsubscribing is handled here, which is the other thing that was
 * being written out by hand at every listener.
 */
export function useWorkspaceEvent<K extends WorkspaceEventName>(
  name: K,
  handler: (detail: WorkspaceEvents[K]) => void,
): void {
  useEffect(() => {
    const listener = (e: Event) => {
      handler((e as CustomEvent<WorkspaceEvents[K]>).detail);
    };
    const key = eventName(name);
    window.addEventListener(key, listener);
    return () => window.removeEventListener(key, listener);
  }, [name, handler]);
}

/**
 * Subscribes outside React (a module-level store, a non-component listener).
 * Returns the unsubscribe function.
 */
export function subscribe<K extends WorkspaceEventName>(
  name: K,
  handler: (detail: WorkspaceEvents[K]) => void,
): () => void {
  if (typeof window === "undefined") return () => {};
  const listener = (e: Event) => {
    handler((e as CustomEvent<WorkspaceEvents[K]>).detail);
  };
  const key = eventName(name);
  window.addEventListener(key, listener);
  return () => window.removeEventListener(key, listener);
}
