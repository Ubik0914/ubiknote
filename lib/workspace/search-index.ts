"use client";

// The workspace search index: kept in the browser, warmed before it is asked
// for, and refreshed by difference rather than by refetching.
//
// It used to be built the first time the Search view was opened, and thrown
// away on every page load. For a four-hundred-note workspace that was four
// hundred and one GitHub requests and about three seconds of "Building search
// index…", paid again after every reload — while the matching it was all for
// takes a couple of milliseconds.
//
// Three changes, in the order they matter:
//
//  - It lives in IndexedDB, keyed by workspace and branch, so the second visit
//    starts with the whole index already in hand.
//  - A refresh asks for the manifest (one request: every note's path and blob
//    SHA) and fetches only the SHAs it does not already hold. A blob is named
//    by its own hash, so a note whose SHA we have cannot have changed. A
//    session where two notes were edited costs two reads.
//  - It is started when the workspace loads, not when Search is opened, so by
//    the time anybody presses ⌘⇧F the answer is usually already there.
//
// Subscribers are pushed each state as it happens, so the panel can show a
// cached index immediately and then quietly update when the refresh lands.

import { capabilitiesFor } from "@/lib/workspace/backend";
import {
  assembleIndex,
  planIndexRefresh,
  type IndexedDocument,
  type IndexManifestEntry,
} from "@/lib/workspace/search-index-diff";

const DB_NAME = "websidian-search";
const DB_VERSION = 1;
const STORE = "indexes";

/** How long a stored index may be reused without checking the manifest. */
const REVALIDATE_AFTER_MS = 30_000;

export type SearchIndexState = {
  /** The notes, or null while there is nothing to show yet. */
  documents: IndexedDocument[] | null;
  /** A refresh is in flight. Documents may still be readable meanwhile. */
  loading: boolean;
  /** Set when the index could not be built or refreshed. */
  error: string | null;
  /** The workspace is larger than the index is allowed to cover. */
  truncated: boolean;
  /** True once this index has been checked against the remote this session. */
  fresh: boolean;
};

type StoredIndex = {
  key: string;
  documents: IndexedDocument[];
  truncated: boolean;
  savedAt: number;
};

function workspaceKey(owner: string, repo: string, ref: string): string {
  return `${owner}/${repo}@${ref}`;
}

// ── storage ────────────────────────────────────────────────────────────────

function isBrowser(): boolean {
  return typeof window !== "undefined" && typeof indexedDB !== "undefined";
}

let dbPromise: Promise<IDBDatabase> | null = null;

function openDb(): Promise<IDBDatabase> {
  if (!isBrowser()) return Promise.reject(new Error("no IndexedDB"));
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE)) {
        db.createObjectStore(STORE, { keyPath: "key" });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error("failed to open IndexedDB"));
  });
  return dbPromise;
}

function promisify<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error("IndexedDB request failed"));
  });
}

async function readStored(key: string): Promise<StoredIndex | null> {
  try {
    const db = await openDb();
    const row = await promisify<StoredIndex | undefined>(
      db.transaction(STORE, "readonly").objectStore(STORE).get(key),
    );
    return row ?? null;
  } catch {
    // A browser with storage blocked simply has no cache; everything below
    // still works, it is just the slow path every time.
    return null;
  }
}

/**
 * How many workspaces' indexes to keep. Somebody who opens a dozen
 * repositories should not carry a dozen copies of their notes around forever;
 * the ones they actually use are rewritten on every visit, so least-recently-
 * written is a good enough proxy for least-recently-used.
 */
const MAX_STORED_WORKSPACES = 5;

async function writeStored(row: StoredIndex): Promise<void> {
  try {
    const db = await openDb();
    await promisify(db.transaction(STORE, "readwrite").objectStore(STORE).put(row));
    await pruneStored();
  } catch {
    // Quota, private browsing, blocked storage. Not worth telling anyone about:
    // search still works, it just will not be instant next time.
  }
}

/** Drop the least recently written indexes once there are too many. */
async function pruneStored(): Promise<void> {
  try {
    const db = await openDb();
    const rows = await promisify<StoredIndex[]>(
      db.transaction(STORE, "readonly").objectStore(STORE).getAll(),
    );
    if (rows.length <= MAX_STORED_WORKSPACES) return;
    const stale = rows
      .sort((a, b) => b.savedAt - a.savedAt)
      .slice(MAX_STORED_WORKSPACES);
    const store = db.transaction(STORE, "readwrite").objectStore(STORE);
    await Promise.all(stale.map((r) => promisify(store.delete(r.key))));
  } catch {
    // Nothing to prune, or no storage at all.
  }
}

/** Forget a workspace's stored index — used when it is explicitly rebuilt. */
async function clearStoredIndex(
  owner: string,
  repo: string,
  ref: string,
): Promise<void> {
  try {
    const db = await openDb();
    await promisify(
      db.transaction(STORE, "readwrite").objectStore(STORE).delete(workspaceKey(owner, repo, ref)),
    );
  } catch {
    // Nothing stored, or no storage at all.
  }
}

/**
 * The newest index this browser holds for a workspace, on whatever branch it
 * was built for — or null.
 *
 * For reading without a network (components/offline-workspace.tsx): there is
 * no server then to say which branch is the default, so the branch is taken
 * from what was stored, and the most recently written one wins.
 */
export async function readStoredWorkspaceIndex(
  owner: string,
  repo: string,
): Promise<{ ref: string; documents: IndexedDocument[]; truncated: boolean; savedAt: number } | null> {
  try {
    const db = await openDb();
    const rows = await promisify<StoredIndex[]>(
      db.transaction(STORE, "readonly").objectStore(STORE).getAll(),
    );
    const prefix = `${owner}/${repo}@`;
    const row = rows
      .filter((r) => r.key.startsWith(prefix))
      .sort((a, b) => b.savedAt - a.savedAt)[0];
    if (!row) return null;
    return {
      ref: row.key.slice(prefix.length),
      documents: row.documents,
      truncated: row.truncated,
      savedAt: row.savedAt,
    };
  } catch {
    return null;
  }
}

// ── the live index ─────────────────────────────────────────────────────────

type Entry = {
  state: SearchIndexState;
  listeners: Set<(s: SearchIndexState) => void>;
  /** The refresh currently running, so two callers share one. */
  inFlight: Promise<void> | null;
  /** When the last successful remote check finished. */
  checkedAt: number;
};

const entries = new Map<string, Entry>();

const EMPTY: SearchIndexState = {
  documents: null,
  loading: false,
  error: null,
  truncated: false,
  fresh: false,
};

function entryFor(key: string): Entry {
  let entry = entries.get(key);
  if (!entry) {
    entry = { state: EMPTY, listeners: new Set(), inFlight: null, checkedAt: 0 };
    entries.set(key, entry);
  }
  return entry;
}

function publish(key: string, patch: Partial<SearchIndexState>): void {
  const entry = entryFor(key);
  entry.state = { ...entry.state, ...patch };
  for (const listener of entry.listeners) listener(entry.state);
}

/** Subscribe to a workspace's index. Returns an unsubscribe. */
export function subscribeSearchIndex(
  owner: string,
  repo: string,
  ref: string,
  listener: (state: SearchIndexState) => void,
): () => void {
  const key = workspaceKey(owner, repo, ref);
  const entry = entryFor(key);
  entry.listeners.add(listener);
  listener(entry.state);
  return () => {
    entry.listeners.delete(listener);
  };
}

type Manifest = { ref: string; entries: IndexManifestEntry[]; truncated: boolean };

async function fetchManifest(
  owner: string,
  repo: string,
  ref: string,
): Promise<Manifest> {
  const params = new URLSearchParams({ owner, repo, ref });
  const res = await fetch(`/api/workspace/search-index?${params}`);
  if (!res.ok) {
    const d = (await res.json().catch(() => ({}))) as { error?: string };
    throw Object.assign(new Error(d.error ?? `Failed to read the workspace (${res.status})`), {
      status: res.status,
    });
  }
  return (await res.json()) as Manifest;
}

/** The route's own per-request cap; a larger plan is walked a page at a time. */
const BLOBS_PER_REQUEST = 500;

async function fetchBlobs(
  owner: string,
  repo: string,
  shas: string[],
): Promise<{ blobs: { sha: string; content: string }[]; truncated: boolean }> {
  if (shas.length === 0) return { blobs: [], truncated: false };
  const blobs: { sha: string; content: string }[] = [];
  let truncated = false;
  // A first build of a large vault is several requests rather than one that
  // holds a connection open while the server reads a thousand notes.
  for (let i = 0; i < shas.length; i += BLOBS_PER_REQUEST) {
    const page = shas.slice(i, i + BLOBS_PER_REQUEST);
    const res = await fetch("/api/workspace/search-index", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ owner, repo, shas: page }),
    });
    if (!res.ok) {
      const d = (await res.json().catch(() => ({}))) as { error?: string };
      throw Object.assign(new Error(d.error ?? `Failed to read notes (${res.status})`), {
        status: res.status,
      });
    }
    const body = (await res.json()) as {
      blobs: { sha: string; content: string }[];
      truncated: boolean;
    };
    blobs.push(...body.blobs);
    truncated = truncated || body.truncated;
  }
  return { blobs, truncated };
}

/**
 * Make sure the index is present and current.
 *
 * Safe to call as often as you like: a refresh already running is joined
 * rather than duplicated, and a check that happened moments ago is not
 * repeated unless `force` says so.
 *
 * `onUnauthorized` is handed the 401 rather than this module acting on it —
 * redirecting to the login page is the caller's decision, and a background
 * warm-up has no business doing it silently.
 */
export async function ensureSearchIndex(
  owner: string,
  repo: string,
  ref: string,
  opts: { force?: boolean; onUnauthorized?: () => void } = {},
): Promise<void> {
  if (!capabilitiesFor(owner, repo).fullTextSearch) {
    publish(workspaceKey(owner, repo, ref), {
      documents: [],
      error: "Full-text search isn't available in this workspace.",
      loading: false,
      fresh: true,
    });
    return;
  }

  const key = workspaceKey(owner, repo, ref);
  const entry = entryFor(key);
  if (entry.inFlight) return entry.inFlight;
  if (
    !opts.force &&
    entry.state.fresh &&
    Date.now() - entry.checkedAt < REVALIDATE_AFTER_MS
  ) {
    return;
  }

  const run = (async () => {
    publish(key, { loading: true, error: null });
    try {
      // Whatever is on disk, shown first. Search works against it while the
      // manifest is still in the air.
      let cached = entry.state.documents;
      if (cached === null && !opts.force) {
        const stored = await readStored(key);
        if (stored) {
          cached = stored.documents;
          publish(key, { documents: stored.documents, truncated: stored.truncated });
        }
      }

      const manifest = await fetchManifest(owner, repo, ref);
      const plan = planIndexRefresh(manifest.entries, cached ?? []);
      const { blobs, truncated: missed } = await fetchBlobs(owner, repo, plan.fetch);
      const documents = assembleIndex(manifest.entries, plan.reused, blobs);
      const truncated = manifest.truncated || missed;

      entry.checkedAt = Date.now();
      publish(key, { documents, truncated, loading: false, error: null, fresh: true });
      await writeStored({ key, documents, truncated, savedAt: Date.now() });
    } catch (err) {
      const status = (err as { status?: number }).status;
      if (status === 401) {
        opts.onUnauthorized?.();
        publish(key, { loading: false });
        return;
      }
      // A failed refresh leaves whatever was already there in place: a
      // slightly stale index you can search beats an empty one you cannot.
      publish(key, {
        loading: false,
        error: err instanceof Error ? err.message : "Failed to build search index",
      });
    } finally {
      entry.inFlight = null;
    }
  })();

  entry.inFlight = run;
  return run;
}

/** Rebuild from scratch, ignoring everything stored. */
export async function rebuildSearchIndex(
  owner: string,
  repo: string,
  ref: string,
  opts: { onUnauthorized?: () => void } = {},
): Promise<void> {
  await clearStoredIndex(owner, repo, ref);
  publish(workspaceKey(owner, repo, ref), { documents: null, fresh: false });
  await ensureSearchIndex(owner, repo, ref, { force: true, ...opts });
}

/**
 * Fold a note we just saved straight into the index.
 *
 * Without this, a note you edit is stale in search until the next manifest
 * check — which is a strange thing to be wrong about, since we are the ones
 * who changed it. Costs nothing: no request, no round trip.
 */
export function updateIndexedNote(
  owner: string,
  repo: string,
  ref: string,
  path: string,
  content: string,
  sha: string | undefined,
): void {
  const key = workspaceKey(owner, repo, ref);
  const entry = entries.get(key);
  const documents = entry?.state.documents;
  if (!documents || !sha) return;

  const next = documents.slice();
  const at = next.findIndex((d) => d.path === path);
  if (at >= 0) next[at] = { path, sha, content };
  else next.push({ path, sha, content });

  publish(key, { documents: next });
  void writeStored({
    key,
    documents: next,
    truncated: entry!.state.truncated,
    savedAt: Date.now(),
  });
}
