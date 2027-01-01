// The notes open as tabs in the installed desktop app.
//
// Per device and per workspace, in localStorage, like the other records of
// where this browser was (recent-notes.ts, last-view.ts): the list is read on
// the first render, and another window of the app sees it change.
//
// Only which notes are open is kept. The one on screen is whatever the address
// says, so a tab is never a second answer to "which note is this", and only
// that note is mounted — autosave and co-editing run once however many tabs
// there are. What the others keep is how far they were scrolled, in memory.

import { storageKey } from "@/lib/branding";
import { paneAwake, paneHost } from "@/lib/workspace/pane-window";
import { applyToPaths, type TreeChange } from "@/lib/workspace/optimistic-tree";

/** More than anybody reads from a strip; the oldest go first. */
export const MAX_NOTE_TABS = 50;

const keyFor = (owner: string, repo: string) => storageKey(`noteTabs:${owner}/${repo}`);

// ── the list, as pure functions ────────────────────────────────────────────

export function parseTabs(raw: string | null): string[] {
  if (!raw) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return [...new Set(parsed.filter((p): p is string => typeof p === "string" && p !== ""))];
  } catch {
    return [];
  }
}

/** The tabs with `path` among them: where it is, or right after `after`. */
export function withTab(tabs: readonly string[], path: string, after: string | null): string[] {
  if (tabs.includes(path)) return [...tabs];
  const at = after === null ? -1 : tabs.indexOf(after);
  const next = at < 0 ? [...tabs, path] : [...tabs.slice(0, at + 1), path, ...tabs.slice(at + 1)];
  while (next.length > MAX_NOTE_TABS) next.splice(next[0] === path ? 1 : 0, 1);
  return next;
}

/** The tabs with `path` put before the one at `at`, whether it was among them or not. */
export function placeTab(tabs: readonly string[], path: string, at: number): string[] {
  const before = tabs.slice(0, at).filter((p) => p !== path);
  return [...before, path, ...tabs.slice(at).filter((p) => p !== path)];
}

/** The tabs with a closed one back where it was. */
export function withTabAt(tabs: readonly string[], path: string, at: number): string[] {
  return tabs.includes(path) ? [...tabs] : [...tabs.slice(0, at), path, ...tabs.slice(at)];
}

/** What to show once `path` is closed: the tab to its right, else to its left. */
export function tabAfterClosing(tabs: readonly string[], path: string): string | null {
  const at = tabs.indexOf(path);
  return tabs[at + 1] ?? tabs[at - 1] ?? null;
}

/** The tab one along from `from`, round the ends; null when there is no other. */
export function tabBeside(
  tabs: readonly string[],
  from: string | null,
  step: 1 | -1,
): string | null {
  const at = from === null ? -1 : tabs.indexOf(from);
  const next = at < 0 ? (step === 1 ? 0 : tabs.length - 1) : (at + step + tabs.length) % tabs.length;
  return next === at ? null : (tabs[next] ?? null);
}

/** Renames and moves carried over, a folder's included. Removals are left to
 * {@link visibleTabs}, so undoing a delete brings the tab back too. */
export function moveTabs(tabs: readonly string[], changes: readonly TreeChange[]): string[] {
  return [...new Set(applyToPaths(tabs, changes.filter((c) => c.kind === "move")))];
}

/**
 * The tabs to draw: those whose note is there. `paths` is null while the file
 * list is not known in full, and then nothing is judged missing. The open note
 * always stays — one just created may not be in the list yet.
 */
export function visibleTabs(
  tabs: readonly string[],
  paths: ReadonlySet<string> | null,
  active: string | null,
): string[] {
  return paths === null ? [...tabs] : tabs.filter((p) => p === active || paths.has(p));
}

// ── where it is kept ───────────────────────────────────────────────────────

const listeners = new Set<() => void>();
// What storage could not take (full, or refused) still holds for this window.
const fallback = new Map<string, string>();

/** The stored text: a stable snapshot for useSyncExternalStore. */
export function readTabsRaw(owner: string, repo: string): string {
  const key = keyFor(owner, repo);
  const held = fallback.get(key);
  if (held !== undefined) return held;
  try {
    return localStorage.getItem(key) ?? "";
  } catch {
    return "";
  }
}

export function updateTabs(
  owner: string,
  repo: string,
  change: (tabs: string[]) => string[],
): void {
  const key = keyFor(owner, repo);
  const before = readTabsRaw(owner, repo);
  const after = JSON.stringify(change(parseTabs(before)));
  if (after === before) return;
  try {
    localStorage.setItem(key, after);
    fallback.delete(key);
  } catch {
    fallback.set(key, after);
  }
  for (const l of listeners) l();
}

/** A pane that is gone leaves no list behind. */
export function dropTabs(owner: string, repo: string): void {
  fallback.delete(keyFor(owner, repo));
  try {
    localStorage.removeItem(keyFor(owner, repo));
  } catch {}
}

export function subscribeTabs(listener: () => void): () => void {
  listeners.add(listener);
  window.addEventListener("storage", listener);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", listener);
  };
}

// ── the keyboard's way in ──────────────────────────────────────────────────

export type TabCommand = "previous" | "next" | "new" | "close" | "reopen";

let commands: ((command: TabCommand) => boolean) | null = null;

/** The strip on screen takes the commands; null when it goes. */
export function setTabCommands(run: ((command: TabCommand) => boolean) | null): void {
  commands = run;
}

/** False when this window has no tabs for it, and the key is someone else's. */
export function runTabCommand(command: TabCommand): boolean {
  return commands?.(command) ?? false;
}

// ── how far each was scrolled ──────────────────────────────────────────────

// Whether this window is showing tabs (components/note-tabs.tsx says). Without
// them a note opens at its top, as it always has.
let tabsOn = false;
/** Shared with the panes, which have the notes (lib/workspace/pane-window.ts). */
export const scrolled = new Map<string, number>();
const scrollKey = (owner: string, repo: string, path: string) => `${owner}/${repo}:${path}`;

export function setTabsOn(on: boolean): void {
  tabsOn = on;
  if (!on) scrolled.clear();
}

/** Keep a note's position, 0 to 1, for as long as it has a tab. */
export function rememberTabScroll(owner: string, repo: string, path: string, ratio: number): void {
  // Never seen, so never scrolled.
  if (!paneAwake()) return;
  const key = scrollKey(owner, repo, path);
  const host = paneHost();
  if (host) {
    host.scrolled.set(key, ratio);
    return;
  }
  if (tabsOn && parseTabs(readTabsRaw(owner, repo)).includes(path)) scrolled.set(key, ratio);
  else scrolled.delete(key);
}

export function tabScroll(owner: string, repo: string, path: string): number {
  return (paneHost()?.scrolled ?? scrolled).get(scrollKey(owner, repo, path)) ?? 0;
}
