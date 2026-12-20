"use client";

// The dates and activity the home needs from the backend, fetched after the
// home has drawn and shared between visits.
//
// On GitHub both cost the server several calls to GitHub, so a reply is kept:
// in memory for the page's life, and in localStorage so that the next visit —
// a reload, or the app opened again tomorrow — draws the home from the last
// reply at once. A kept reply younger than TTL_MS is used as it is; an older
// one is still shown while a fresh one is asked for, then replaced
// (stale-while-revalidate). Nothing here blocks the home: a section waiting on
// these shows its skeleton, and is hidden if the request fails with nothing
// kept to show.

import { useEffect, useMemo, useState, useSyncExternalStore } from "react";

import { storageKey } from "@/lib/branding";
import { emit, subscribe } from "@/lib/workspace/events";
import {
  apiActivity,
  apiNoteDates,
  type Activity,
  type NoteDates,
} from "@/lib/workspace/file-api";
import { readLayout, readPins, readViews, type HomeLayout } from "@/lib/workspace/home-store";
import { ensureSearchIndex } from "@/lib/workspace/search-index";
import { LOCAL_OWNER, LOCAL_REPO } from "@/lib/workspace/workspace-ref";

const TTL_MS = 2 * 60_000;
const inflight = new Map<string, { at: number; value: Promise<unknown> }>();

function fetchOnce<T>(key: string, load: () => Promise<T>): Promise<T> {
  const hit = inflight.get(key);
  if (hit && Date.now() - hit.at < TTL_MS) return hit.value as Promise<T>;
  const value = load();
  inflight.set(key, { at: Date.now(), value });
  // A failure is not kept: the next visit asks again.
  value.catch(() => inflight.delete(key));
  return value;
}

// ─── Kept replies (localStorage) ───────────────────────────────────────────

const KEPT_PREFIX = storageKey("homeCache:");
type Kept<T> = { at: number; value: T };

function readKept<T>(key: string): Kept<T> | null {
  try {
    const raw = localStorage.getItem(KEPT_PREFIX + key);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as unknown;
    if (
      typeof parsed === "object" &&
      parsed !== null &&
      typeof (parsed as Kept<T>).at === "number" &&
      "value" in parsed
    ) {
      return parsed as Kept<T>;
    }
  } catch {
    // Storage blocked, or a value from an older build: treated as nothing kept.
  }
  return null;
}

function writeKept<T>(key: string, value: T): void {
  try {
    localStorage.setItem(KEPT_PREFIX + key, JSON.stringify({ at: Date.now(), value }));
  } catch {
    // Full or blocked: the home still works, it only fetches again next time.
  }
}

function forgetKept(match: (key: string) => boolean): void {
  try {
    for (let i = localStorage.length - 1; i >= 0; i--) {
      const k = localStorage.key(i);
      if (k?.startsWith(KEPT_PREFIX) && match(k.slice(KEPT_PREFIX.length))) localStorage.removeItem(k);
    }
  } catch {
    // As above.
  }
}

/** Bumped by invalidateHomeData, so the hooks below fetch again. */
let revision = 0;

/** Forgets what was fetched for a workspace, after a write from the home. */
export function invalidateHomeData(owner: string, repo: string): void {
  const mine = (key: string) => key.includes(`|${owner}/${repo}|`);
  for (const key of [...inflight.keys()]) if (mine(key)) inflight.delete(key);
  forgetKept(mine);
  revision += 1;
  emit("home-changed");
}

// A write anywhere in the app — a note saved, created, moved or deleted, from
// the editor, the tree or the home itself — makes the counts, the recent
// updates and the activity out of date. Read them again once the writes go
// quiet (a burst of autosaves is one refresh), and ask the notes index to
// check GitHub too, so a note made here is counted without waiting for its
// next scheduled check.
const WRITE_SETTLE_MS = 1500;
let watching = false;
const settleTimers = new Map<string, ReturnType<typeof setTimeout>>();

function afterWrite(owner: string, repo: string, branch: string | null): void {
  const k = `${owner}/${repo}`;
  const prev = settleTimers.get(k);
  if (prev) clearTimeout(prev);
  settleTimers.set(
    k,
    setTimeout(() => {
      settleTimers.delete(k);
      invalidateHomeData(owner, repo);
      if (branch) void ensureSearchIndex(owner, repo, branch, { force: true }).catch(() => {});
    }, WRITE_SETTLE_MS),
  );
}

/** Start listening for writes (idempotent). The shell calls it, so writes made before the home is first opened count too. */
export function watchWrites(): void {
  if (watching || typeof window === "undefined") return;
  watching = true;
  subscribe("workspace-write", ({ owner, repo, branch }) => afterWrite(owner, repo, branch));
  // The local workspace's store: its notes are read straight from it, so only
  // the home's own kept replies need forgetting.
  subscribe("store-changed", () => afterWrite(LOCAL_OWNER, LOCAL_REPO, null));
}

/** A backend reply for the home: the value to show, and whether one is coming. */
export type Fetched<T> = { value: T | null; pending: boolean };

function useFetched<T>(key: string | null, load: () => Promise<T>): Fetched<T> {
  // What was kept from an earlier visit, shown until the request below
  // answers. Read when the key changes, not only on mount: another workspace
  // has its own.
  const [state, setState] = useState<{ key: string; value: T | null; done: boolean } | null>(null);
  const current = state && state.key === key ? state : null;
  if (key && !current) {
    // Set during render (React's "adjust state when a prop changes"): the
    // kept reply is on screen in the very first paint, not one effect later.
    const kept = readKept<T>(key);
    setState({ key, value: kept?.value ?? null, done: false });
  }

  useEffect(() => {
    if (!key) return;
    const kept = readKept<T>(key);
    if (kept && Date.now() - kept.at < TTL_MS) return;
    let live = true;
    fetchOnce(`${key}#${revision}`, load)
      .then((value) => {
        writeKept(key, value);
        if (live) setState({ key, value, done: true });
      })
      .catch(() => {
        // Hidden rather than shown as an error: these are extras on the home.
        // A kept reply, if any, stays on screen.
        if (live) setState((s) => (s && s.key === key ? { ...s, done: true } : s));
      });
    return () => {
      live = false;
    };
    // `load` is rebuilt every render; the key names what it loads, and the
    // store version (read by the callers) re-runs this after an invalidation.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, revision]);

  if (!key) return { value: null, pending: false };
  const value = current?.value ?? null;
  return { value, pending: value === null && !(current?.done ?? false) };
}

export function useNoteDates(owner: string, repo: string, enabled: boolean): Fetched<NoteDates> {
  watchWrites();
  useStoreVersion();
  return useFetched(enabled ? `dates|${owner}/${repo}|` : null, () => apiNoteDates(owner, repo));
}

export function useActivity(
  owner: string,
  repo: string,
  gitRef: string,
  enabled: boolean,
): Fetched<Activity> {
  watchWrites();
  useStoreVersion();
  // A null reply (no activity to read here) is kept like any other: the
  // section is then hidden, not left waiting.
  return useFetched<Activity | null>(enabled ? `activity|${owner}/${repo}|${gitRef}` : null, () =>
    apiActivity(owner, repo, gitRef),
  ) as Fetched<Activity>;
}

// ─── The per-device record (lib/workspace/home-store.ts) ───────────────────

let version = 0;
const listeners = new Set<() => void>();
let unsubscribe: (() => void) | null = null;

function subscribeStore(onChange: () => void): () => void {
  listeners.add(onChange);
  if (!unsubscribe) {
    const bump = () => {
      version += 1;
      for (const l of listeners) l();
    };
    const offEvent = subscribe("home-changed", bump);
    // Another tab writing the same storage.
    const onStorage = () => bump();
    window.addEventListener("storage", onStorage);
    unsubscribe = () => {
      offEvent();
      window.removeEventListener("storage", onStorage);
    };
  }
  return () => {
    listeners.delete(onChange);
    if (listeners.size === 0 && unsubscribe) {
      unsubscribe();
      unsubscribe = null;
    }
  };
}

/** Re-renders whenever the home's per-device record changes. */
function useStoreVersion(): number {
  return useSyncExternalStore(
    subscribeStore,
    () => version,
    () => -1,
  );
}

/** The sections' order and visibility, read again whenever it changes. */
export function useHomeLayout(sections: readonly string[]): HomeLayout | null {
  const v = useStoreVersion();
  return useMemo(
    () => (v < 0 ? null : readLayout(sections)),
    // `sections` is a module constant at the call site.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [v],
  );
}

/** Views, pins and layout, read again whenever any of them changes. */
export function useHomeRecord(
  owner: string,
  repo: string,
  sections: readonly string[],
): { views: Record<string, number>; pins: string[]; layout: HomeLayout; ready: boolean } {
  const v = useStoreVersion();
  // Read in the same render the change is announced in, so a checkbox or a
  // pin reflects the click at once rather than one render later. `v` is -1
  // only on the server, which has no storage to read.
  return useMemo(
    () =>
      v < 0
        ? { views: {}, pins: [], layout: { order: [...sections], hidden: [] }, ready: false }
        : {
            views: readViews(owner, repo),
            pins: readPins(owner, repo),
            layout: readLayout(sections),
            ready: true,
          },
    // `sections` is a module constant at the call site.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [v, owner, repo],
  );
}
