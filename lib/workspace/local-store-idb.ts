// IndexedDB backend for the local workspace. This is the original (and default)
// storage for `/local`: every note lives entirely in the browser, keyed by
// its workspace-relative path, in a single object store. It's what `/local` uses
// when no real folder is linked (lib/workspace/local-store-fs.ts), and what every
// browser without File System Access support falls back to permanently.
//
// IndexedDB (not localStorage) so the workspace can hold many notes well past the
// ~5 MB string cap, and so reads/writes stay off the main-thread-blocking
// synchronous path.
//
// This module does its own I/O only — it does not fire the store-changed event.
// That's the dispatcher's job (lib/workspace/local-store.ts), so the event fires
// exactly once per mutation regardless of which backend handled it.

import type { LocalFile } from "@/lib/workspace/local-store-types";

const DB_NAME = "websidian-local";
// v2 adds the attachment store; notes stay where they were.
const DB_VERSION = 2;
const STORE = "files";
/** Attachments, by path: { path, blob, updatedAt }. */
const MEDIA_STORE = "media";

function isBrowser(): boolean {
  return typeof window !== "undefined" && typeof indexedDB !== "undefined";
}

let dbPromise: Promise<IDBDatabase> | null = null;

function openDb(): Promise<IDBDatabase> {
  if (!isBrowser()) {
    return Promise.reject(new Error("IndexedDB is only available in the browser."));
  }
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE)) {
        db.createObjectStore(STORE, { keyPath: "path" });
      }
      if (!db.objectStoreNames.contains(MEDIA_STORE)) {
        db.createObjectStore(MEDIA_STORE, { keyPath: "path" });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error("Failed to open IndexedDB."));
  });
  return dbPromise;
}

function tx(
  db: IDBDatabase,
  mode: IDBTransactionMode,
): IDBObjectStore {
  return db.transaction(STORE, mode).objectStore(STORE);
}

function promisify<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error("IndexedDB request failed."));
  });
}

/**
 * A stored record as a file, or null when it is not in the shape one has.
 *
 * What is in the database was written by whichever build of the app was
 * running at the time, or half-written by a tab that closed mid-write, so it is
 * read as data from outside, not as the type it was meant to be. One record
 * missing its content used to take the whole workspace down with it; now that
 * record is simply not a file.
 */
export function asLocalFile(rec: unknown): LocalFile | null {
  if (!rec || typeof rec !== "object") return null;
  const { path, content, updatedAt } = rec as Partial<Record<keyof LocalFile, unknown>>;
  if (typeof path !== "string" || path === "" || typeof content !== "string") return null;
  return {
    path,
    content,
    updatedAt: typeof updatedAt === "number" && Number.isFinite(updatedAt) ? updatedAt : 0,
  };
}

/** Every stored file, unsorted. Records not in a file's shape are left out. */
export async function listFiles(): Promise<LocalFile[]> {
  const db = await openDb();
  const all = await promisify(tx(db, "readonly").getAll() as IDBRequest<unknown[]>);
  return all.map(asLocalFile).filter((f): f is LocalFile => f !== null);
}

/** The stored paths directly inside `dir` (no deeper), hidden folders included. */
export async function listDirFiles(dir: string): Promise<string[]> {
  const prefix = `${dir.replace(/\/+$/, "")}/`;
  return (await listPaths()).filter((p) => p.startsWith(prefix) && !p.slice(prefix.length).includes("/"));
}

/** All stored paths (blob paths), for tree building and link resolution. */
export async function listPaths(): Promise<string[]> {
  const db = await openDb();
  const keys = await promisify(
    tx(db, "readonly").getAllKeys() as IDBRequest<IDBValidKey[]>,
  );
  // A key is a path only when it is a string; anything else was written by
  // something that was not this store.
  return keys.filter((k): k is string => typeof k === "string" && k !== "");
}

/** One file's content, or null when the path doesn't exist. */
export async function getFile(path: string): Promise<string | null> {
  const db = await openDb();
  const rec = await promisify(tx(db, "readonly").get(path) as IDBRequest<unknown>);
  return asLocalFile(rec)?.content ?? null;
}

/** Create or overwrite a file. */
export async function putFile(path: string, content: string): Promise<void> {
  const db = await openDb();
  const store = tx(db, "readwrite");
  const rec: LocalFile = { path, content, updatedAt: Date.now() };
  await promisify(store.put(rec));
}

/** True when a file already lives at `path` (case-sensitive). */
export async function fileExists(path: string): Promise<boolean> {
  const db = await openDb();
  const key = await promisify(
    tx(db, "readonly").getKey(path) as IDBRequest<IDBValidKey | undefined>,
  );
  return key !== undefined;
}

/** Delete a single file. No-op if it's already gone. */
export async function deleteFile(path: string): Promise<void> {
  const db = await openDb();
  await promisify(tx(db, "readwrite").delete(path));
  // A path is a note or an attachment; deleting it from the tree means either.
  await promisify(mediaTx(db, "readwrite").delete(path));
}

/**
 * Delete every file under a folder prefix (the folder itself has no record —
 * folders are implied by their files, matching the GitHub workspace's model).
 */
export async function deleteDir(dirPath: string): Promise<void> {
  const prefix = dirPath.endsWith("/") ? dirPath : `${dirPath}/`;
  const all = await listPaths();
  const db = await openDb();
  const store = tx(db, "readwrite");
  await Promise.all(
    all
      .filter((p) => p === dirPath || p.startsWith(prefix))
      .map((p) => promisify(store.delete(p))),
  );
}

/**
 * Move every file under `oldDir` to sit under `newDir`, preserving the relative
 * sub-path. Used for folder rename/move. Returns the moved paths as
 * `[from, to]` pairs so callers can rewrite links.
 */
export async function moveDir(
  oldDir: string,
  newDir: string,
): Promise<Array<[string, string]>> {
  const prefix = oldDir.endsWith("/") ? oldDir : `${oldDir}/`;
  const files = await listFiles();
  const db = await openDb();
  const store = tx(db, "readwrite");
  const moved: Array<[string, string]> = [];
  for (const f of files) {
    if (!f.path.startsWith(prefix)) continue;
    const rest = f.path.slice(prefix.length);
    const to = `${newDir.endsWith("/") ? newDir.slice(0, -1) : newDir}/${rest}`;
    await promisify(store.put({ ...f, path: to, updatedAt: Date.now() }));
    await promisify(store.delete(f.path));
    moved.push([f.path, to]);
  }
  return moved;
}

/**
 * Rename a file, preserving its content and moving it to `newPath`. Rejects if
 * `newPath` is already taken (callers surface this as a conflict).
 */
export async function renameFile(
  oldPath: string,
  newPath: string,
): Promise<void> {
  if (oldPath === newPath) return;
  const db = await openDb();
  const readStore = tx(db, "readonly");
  const [rec, clash] = await Promise.all([
    promisify(readStore.get(oldPath) as IDBRequest<LocalFile | undefined>),
    promisify(readStore.getKey(newPath) as IDBRequest<IDBValidKey | undefined>),
  ]);
  if (!rec) throw new Error(`No file at ${oldPath}`);
  if (clash !== undefined) throw new Error(`A file already exists at ${newPath}`);
  const writeStore = tx(db, "readwrite");
  await promisify(writeStore.put({ ...rec, path: newPath, updatedAt: Date.now() }));
  await promisify(writeStore.delete(oldPath));
}

// First-run content, mirroring how the GitHub workspace seeds a `.websidian` folder.
// A single welcome note so the empty workspace isn't a blank wall. One line per
// paragraph: a single newline is a line break when the note is read (and on its
// card), so a paragraph wrapped by hand here was drawn broken mid-sentence. Only ever used
// for this (IndexedDB) backend — a linked real folder is never auto-seeded,
// see local-store.ts's seedIfEmpty.
const WELCOME_PATH = "Welcome.md";
const WELCOME_BODY = `# Welcome to your local workspace

This workspace lives **entirely in your browser** (IndexedDB) unless you link a real folder on your device. Nothing is sent to a server and no sign-in is required — it's private to this browser on this device.

- Create notes with the **+** button in the sidebar.
- Edits autosave as you type.
- Link between notes with \`[[Welcome]]\` wiki links.

> Clearing your browser storage for this site will erase these notes, so export anything important — or link a real folder instead, from the account menu.
`;

/**
 * Seed the welcome note the first time the workspace is opened. Idempotent: it only
 * writes when the store is completely empty, so it never clobbers real notes or
 * reappears after the user deletes it.
 */
export async function seedIfEmpty(): Promise<void> {
  const paths = await listPaths();
  if (paths.length > 0) return;
  await putFile(WELCOME_PATH, WELCOME_BODY);
}

// ─── Attachments ────────────────────────────────────────────────────────────

function mediaTx(db: IDBDatabase, mode: IDBTransactionMode): IDBObjectStore {
  return db.transaction(MEDIA_STORE, mode).objectStore(MEDIA_STORE);
}

export async function putMedia(path: string, data: Blob): Promise<void> {
  const db = await openDb();
  await promisify(mediaTx(db, "readwrite").put({ path, blob: data, updatedAt: Date.now() }));
}

export async function getMedia(path: string): Promise<Blob | null> {
  const db = await openDb();
  const rec = (await promisify(mediaTx(db, "readonly").get(path) as IDBRequest<unknown>)) as
    | { blob?: unknown }
    | undefined;
  return rec && rec.blob instanceof Blob ? rec.blob : null;
}

export async function listMediaPaths(): Promise<string[]> {
  const db = await openDb();
  const keys = await promisify(mediaTx(db, "readonly").getAllKeys() as IDBRequest<IDBValidKey[]>);
  return keys.filter((k): k is string => typeof k === "string" && k !== "");
}

/** Removes an attachment; a path with none is left as it is. */
export async function deleteMedia(path: string): Promise<void> {
  const db = await openDb();
  await promisify(mediaTx(db, "readwrite").delete(path));
}
