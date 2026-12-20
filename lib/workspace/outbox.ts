"use client";

// Edits to a GitHub workspace made while there was no network, kept on this
// device until they can be sent.
//
// A save that cannot reach the server is not a failed save any more: the text
// goes here, the editor carries on as if it had been saved, and the next time
// the workspace is online (lib/workspace/outbox-flush.ts) every queued note is
// committed — each guarded by the blob and commit it was based on, exactly as
// the save would have been. One entry per note: later saves of the same note
// replace the text but keep the base the first one recorded, because that is
// what the remote has to still be for the text to apply cleanly.
//
// IndexedDB rather than localStorage: a queue of whole notes can be large, and
// localStorage's few megabytes are shared with every setting the app keeps.

const DB_NAME = "axisnote-outbox";
const DB_VERSION = 1;
const STORE = "edits";

export type QueuedEdit = {
  /** `owner/repo/path` — one entry per note. */
  key: string;
  owner: string;
  repo: string;
  branch: string;
  path: string;
  content: string;
  message: string;
  /** The blob the first queued save was based on; the guard for sending. */
  expectedSha?: string;
  /** The commit that text came from, when the editor knew it. */
  baseCommitSha?: string;
  /** When the latest text was queued. */
  queuedAt: number;
};

function keyFor(owner: string, repo: string, path: string): string {
  return `${owner}/${repo}/${path}`;
}

let dbPromise: Promise<IDBDatabase> | null = null;

function openDb(): Promise<IDBDatabase> {
  if (typeof indexedDB === "undefined") return Promise.reject(new Error("no IndexedDB"));
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      if (!req.result.objectStoreNames.contains(STORE)) {
        req.result.createObjectStore(STORE, { keyPath: "key" });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => {
      dbPromise = null;
      reject(req.error ?? new Error("failed to open IndexedDB"));
    };
  });
  return dbPromise;
}

function promisify<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error("IndexedDB request failed"));
  });
}

/** Notify the open views that the queue changed. */
const listeners = new Set<() => void>();
export function subscribeOutbox(listener: () => void): () => void {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}
function changed(): void {
  for (const l of listeners) l();
}

/**
 * Queue a note's text. Throws only when this browser cannot store anything at
 * all, which the save then reports as the failure it is.
 */
export async function queueEdit(
  edit: Omit<QueuedEdit, "key" | "queuedAt">,
): Promise<void> {
  const db = await openDb();
  const key = keyFor(edit.owner, edit.repo, edit.path);
  const store = db.transaction(STORE, "readwrite").objectStore(STORE);
  const existing = await promisify<QueuedEdit | undefined>(store.get(key));
  const row: QueuedEdit = {
    ...edit,
    key,
    // The base stays the first one: a later save made offline was based on
    // the queued text, not on anything the remote has.
    expectedSha: existing ? existing.expectedSha : edit.expectedSha,
    baseCommitSha: existing ? existing.baseCommitSha : edit.baseCommitSha,
    queuedAt: Date.now(),
  };
  await promisify(db.transaction(STORE, "readwrite").objectStore(STORE).put(row));
  changed();
}

/** Every queued edit for a workspace, oldest first. */
export async function queuedEdits(owner: string, repo: string): Promise<QueuedEdit[]> {
  try {
    const db = await openDb();
    const rows = await promisify<QueuedEdit[]>(
      db.transaction(STORE, "readonly").objectStore(STORE).getAll(),
    );
    return rows
      .filter((r) => r.owner === owner && r.repo === repo)
      .sort((a, b) => a.queuedAt - b.queuedAt);
  } catch {
    return [];
  }
}

/** The queued text for one note, or null. */
export async function queuedEdit(
  owner: string,
  repo: string,
  path: string,
): Promise<QueuedEdit | null> {
  try {
    const db = await openDb();
    const row = await promisify<QueuedEdit | undefined>(
      db.transaction(STORE, "readonly").objectStore(STORE).get(keyFor(owner, repo, path)),
    );
    return row ?? null;
  } catch {
    return null;
  }
}

/**
 * Drop a note's queued text — once it has been sent, or once a save made
 * online has carried it (the editor's buffer holds every queued word, so a
 * save from it supersedes the queue).
 */
export async function dropQueuedEdit(owner: string, repo: string, path: string): Promise<void> {
  try {
    const db = await openDb();
    const store = db.transaction(STORE, "readwrite").objectStore(STORE);
    const key = keyFor(owner, repo, path);
    if (!(await promisify(store.count(key)))) return;
    await promisify(db.transaction(STORE, "readwrite").objectStore(STORE).delete(key));
    changed();
  } catch {
    // Nothing queued, or no storage at all.
  }
}

/**
 * True when a failed request means "no network" rather than "the server said
 * no": the browser says it is offline, or `fetch` itself rejected (it rejects
 * with a TypeError for a connection that never happened, and resolves for any
 * answer the server gives).
 */
export function isNetworkFailure(error: unknown): boolean {
  if (typeof navigator !== "undefined" && navigator.onLine === false) return true;
  return error instanceof TypeError;
}
