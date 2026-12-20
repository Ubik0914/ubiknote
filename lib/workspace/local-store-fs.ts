// Folder backend for the local workspace: reads and writes real files under a
// `FileSystemDirectoryHandle` the user picked via the File System Access API
// (Chromium only — Safari/Firefox don't implement it, see
// isFolderPickerSupported in local-store.ts). Notes here are the actual files
// on disk, not a copy: editing one in the app changes the same file another
// app on the same machine would see.
//
// Scope is deliberately narrower than a real filesystem browser: only `.md`
// files (plus the `.meta` empty-folder marker the app already writes for the
// GitHub/IndexedDB backends — see file-tree.tsx's "new folder" action) are
// tracked at all. Everything else in the folder — images, a `.git`, an
// `.obsidian`, unrelated documents — is invisible to the workspace: never listed,
// never read, never touched. This isn't just scope discipline: `listFiles()`
// text-decodes every tracked file's content (for wiki-link rewriting on
// rename/move), which would be wrong — and, over a large `.git`, slow — if it
// tried to do that to arbitrary binary content sitting in the same folder.
//
// This module does its own I/O only — it does not fire the store-changed event.
// That's the dispatcher's job (lib/workspace/local-store.ts).

import type { LocalFile, LocalStoreBackend } from "@/lib/workspace/local-store-types";
import { MEDIA_DIR, mediaKind } from "@/lib/workspace/media";

function isBrowser(): boolean {
  return typeof window !== "undefined" && typeof indexedDB !== "undefined";
}

/** Whether this browser can show the "pick a folder" dialog at all. */
export function isFolderPickerSupported(): boolean {
  return typeof window !== "undefined" && "showDirectoryPicker" in window;
}

function isNotFound(err: unknown): boolean {
  return err instanceof DOMException && err.name === "NotFoundError";
}

function splitPath(path: string): string[] {
  return path.split("/").filter((seg) => seg.length > 0);
}

/** A directory a tracked file may live in — dot-directories are never entered. */
function isTrackedDir(name: string): boolean {
  return !name.startsWith(".");
}

/** A file this workspace tracks: Markdown, or the empty-folder `.meta` marker. */
function isTrackedFile(name: string): boolean {
  return /\.md$/i.test(name) || name === ".meta";
}

/**
 * Walk from `root` to the directory named by `segments`, optionally creating
 * any that don't exist yet. Returns null (rather than throwing) when a
 * segment is missing and `create` is false — every caller treats "not there"
 * as a normal, expected outcome (a lookup miss, a delete of something already
 * gone), not an error.
 */
async function resolveDir(
  root: FileSystemDirectoryHandle,
  segments: readonly string[],
  create: boolean,
): Promise<FileSystemDirectoryHandle | null> {
  let dir = root;
  for (const seg of segments) {
    try {
      dir = await dir.getDirectoryHandle(seg, { create });
    } catch (err) {
      if (isNotFound(err)) return null;
      throw err;
    }
  }
  return dir;
}

/** The file handle for `path`, or null if it (or a parent directory) is missing. */
async function resolveFile(
  root: FileSystemDirectoryHandle,
  path: string,
  create: boolean,
): Promise<FileSystemFileHandle | null> {
  const segments = splitPath(path);
  const name = segments.pop();
  if (!name) return null;
  const dir = await resolveDir(root, segments, create);
  if (!dir) return null;
  try {
    return await dir.getFileHandle(name, { create });
  } catch (err) {
    if (isNotFound(err)) return null;
    throw err;
  }
}

type Entry = { path: string; handle: FileSystemFileHandle };

/**
 * Every tracked file under `dir`, depth-first in the order the directory lists
 * them. Sibling folders are walked at the same time rather than one after
 * another — each level is a round trip to the disk, and a vault is many
 * folders wide — and their results are put back in listing order, so the
 * answer is the one a sequential walk gave.
 */
async function walk(dir: FileSystemDirectoryHandle, prefix: string): Promise<Entry[]> {
  const parts: Array<Entry | Promise<Entry[]>> = [];
  for await (const [name, handle] of dir.entries()) {
    const path = prefix ? `${prefix}/${name}` : name;
    if (handle.kind === "directory") {
      if (isTrackedDir(name)) parts.push(walk(handle as FileSystemDirectoryHandle, path));
    } else if (isTrackedFile(name)) {
      parts.push({ path, handle: handle as FileSystemFileHandle });
    }
  }
  const out: Entry[] = [];
  for (const part of parts) {
    if (part instanceof Promise) out.push(...(await part));
    else out.push(part);
  }
  return out;
}

/** Every tracked path under `root`, depth-first. Exported for testing. */
export async function listPathsFs(root: FileSystemDirectoryHandle): Promise<string[]> {
  return (await walk(root, "")).map((e) => e.path);
}

/** How many files are read at once: enough to keep the disk busy, few enough not to stall it. */
const READ_CONCURRENCY = 24;

type CachedText = { modified: number; size: number; content: string };

/**
 * The text of each file as last read, per folder. A file whose time and size
 * have not moved since is not read again: on a return to the tab, or after
 * another program touched one note, the walk re-reads only what changed.
 */
const textCache = new WeakMap<FileSystemDirectoryHandle, Map<string, CachedText>>();

/** Every tracked file's path and content under `root`. Exported for testing. */
export async function listFilesFs(root: FileSystemDirectoryHandle): Promise<LocalFile[]> {
  const entries = await walk(root, "");
  const previous = textCache.get(root) ?? new Map<string, CachedText>();
  const next = new Map<string, CachedText>();
  const out: Array<LocalFile | null> = new Array(entries.length).fill(null);
  let cursor = 0;
  const worker = async () => {
    while (cursor < entries.length) {
      const i = cursor++;
      const { path, handle } = entries[i];
      let file: File;
      try {
        file = await handle.getFile();
      } catch (err) {
        if (isNotFound(err)) continue; // vanished between the listing and the read
        throw err;
      }
      const hit = previous.get(path);
      const content =
        hit && hit.modified === file.lastModified && hit.size === file.size
          ? hit.content
          : await file.text();
      next.set(path, { modified: file.lastModified, size: file.size, content });
      out[i] = { path, content, updatedAt: file.lastModified };
    }
  };
  await Promise.all(Array.from({ length: Math.min(READ_CONCURRENCY, entries.length) }, worker));
  textCache.set(root, next);
  return out.filter((f): f is LocalFile => f !== null);
}

export async function getFileFs(
  root: FileSystemDirectoryHandle,
  path: string,
): Promise<string | null> {
  const fh = await resolveFile(root, path, false);
  if (!fh) return null;
  const file = await fh.getFile();
  return file.text();
}

export async function putFileFs(
  root: FileSystemDirectoryHandle,
  path: string,
  content: string,
): Promise<void> {
  const fh = await resolveFile(root, path, true);
  if (!fh) throw new Error(`Couldn't create ${path}`);
  const writable = await fh.createWritable();
  await writable.write(content);
  await writable.close();
}

export async function fileExistsFs(
  root: FileSystemDirectoryHandle,
  path: string,
): Promise<boolean> {
  return (await resolveFile(root, path, false)) !== null;
}

export async function deleteFileFs(
  root: FileSystemDirectoryHandle,
  path: string,
): Promise<void> {
  const segments = splitPath(path);
  const name = segments.pop();
  if (!name) return;
  const dir = await resolveDir(root, segments, false);
  if (!dir) return; // already gone
  try {
    await dir.removeEntry(name);
  } catch (err) {
    if (!isNotFound(err)) throw err;
  }
}

export async function deleteDirFs(
  root: FileSystemDirectoryHandle,
  dirPath: string,
): Promise<void> {
  const segments = splitPath(dirPath);
  const name = segments.pop();
  if (!name) return; // refuse to remove the linked root itself
  const parent = await resolveDir(root, segments, false);
  if (!parent) return;
  try {
    await parent.removeEntry(name, { recursive: true });
  } catch (err) {
    if (!isNotFound(err)) throw err;
  }
}

/**
 * There's no native "move a directory" in the File System Access API, so this
 * copies every tracked file under `oldDir` to the same relative path under
 * `newDir`, then removes `oldDir`. Mirrors the IndexedDB backend's own
 * put-then-delete approach (moveDir in local-store-idb.ts) rather than doing
 * anything cleverer — same shape, same [from, to] return value for callers
 * that rewrite links off it.
 */
export async function moveDirFs(
  root: FileSystemDirectoryHandle,
  oldDir: string,
  newDir: string,
): Promise<Array<[string, string]>> {
  const prefix = oldDir.endsWith("/") ? oldDir : `${oldDir}/`;
  const files = await listFilesFs(root);
  const newBase = newDir.endsWith("/") ? newDir.slice(0, -1) : newDir;
  const moved: Array<[string, string]> = [];
  for (const f of files) {
    if (!f.path.startsWith(prefix)) continue;
    const rest = f.path.slice(prefix.length);
    const newPath = `${newBase}/${rest}`;
    await putFileFs(root, newPath, f.content);
    moved.push([f.path, newPath]);
  }
  await deleteDirFs(root, oldDir);
  return moved;
}

export async function renameFileFs(
  root: FileSystemDirectoryHandle,
  oldPath: string,
  newPath: string,
): Promise<void> {
  if (oldPath === newPath) return;
  const content = await getFileFs(root, oldPath);
  if (content === null) throw new Error(`No file at ${oldPath}`);
  if (await fileExistsFs(root, newPath)) {
    throw new Error(`A file already exists at ${newPath}`);
  }
  await putFileFs(root, newPath, content);
  await deleteFileFs(root, oldPath);
}

/** Wrap a picked/restored directory handle as a LocalStoreBackend. */
/** Writes an attachment's bytes, making its folders as needed. */
export async function putMediaFs(root: FileSystemDirectoryHandle, path: string, data: Blob): Promise<void> {
  const fh = await resolveFile(root, path, true);
  if (!fh) throw new Error(`Couldn't create ${path}`);
  const writable = await fh.createWritable();
  try {
    await writable.write(data);
  } finally {
    await writable.close();
  }
}

/** An attachment's bytes, or null when there is no such file. */
export async function getMediaFs(root: FileSystemDirectoryHandle, path: string): Promise<Blob | null> {
  const fh = await resolveFile(root, path, false);
  return fh ? fh.getFile() : null;
}

/**
 * Every attachment in the folder's `.media/` — the one dot-directory the walk
 * above enters for this, since it is the app's own and its files are media,
 * not notes. Anything in it that is not media is left out.
 */
export async function listMediaPathsFs(root: FileSystemDirectoryHandle): Promise<string[]> {
  const dir = await resolveDir(root, [MEDIA_DIR], false);
  if (!dir) return [];
  const out: string[] = [];
  const walkAll = async (d: FileSystemDirectoryHandle, prefix: string) => {
    for await (const [name, handle] of d.entries()) {
      const path = `${prefix}/${name}`;
      if (handle.kind === "directory") await walkAll(handle as FileSystemDirectoryHandle, path);
      else if (mediaKind(name)) out.push(path);
    }
  };
  await walkAll(dir, MEDIA_DIR);
  return out;
}

/** The files directly inside `dir`, even under a dot-directory the walk never enters. */
export async function listDirFilesFs(root: FileSystemDirectoryHandle, dir: string): Promise<string[]> {
  const segments = dir.split("/").filter(Boolean);
  const handle = await resolveDir(root, segments, false);
  if (!handle) return [];
  const out: string[] = [];
  for await (const [name, entry] of handle.entries()) {
    if (entry.kind === "file") out.push(`${segments.join("/")}/${name}`);
  }
  return out.sort();
}

export function createFsBackend(root: FileSystemDirectoryHandle): LocalStoreBackend {
  return {
    listFiles: () => listFilesFs(root),
    listPaths: () => listPathsFs(root),
    getFile: (path) => getFileFs(root, path),
    putFile: (path, content) => putFileFs(root, path, content),
    fileExists: (path) => fileExistsFs(root, path),
    deleteFile: (path) => deleteFileFs(root, path),
    deleteDir: (path) => deleteDirFs(root, path),
    moveDir: (oldDir, newDir) => moveDirFs(root, oldDir, newDir),
    renameFile: (oldPath, newPath) => renameFileFs(root, oldPath, newPath),
    putMedia: (path, data) => putMediaFs(root, path, data),
    getMedia: (path) => getMediaFs(root, path),
    listMediaPaths: () => listMediaPathsFs(root),
    listDirFiles: (dir) => listDirFilesFs(root, dir),
  };
}

// ─── Handle persistence ─────────────────────────────────────────────────────
//
// A FileSystemDirectoryHandle is structured-cloneable, so it can be put
// straight into IndexedDB like any other value — that's how a linked folder
// survives a reload. A separate tiny database (not local-store-idb's `files`
// store) keeps this concern from ever touching note content.
//
// Every folder ever opened is kept, not just the last one. Re-picking a vault
// through the OS folder dialog to get back to it is the kind of chore a
// browser is supposed to absorb; with the handles kept, switching between two
// of them is a click. The `meta` store holds which one is current — "the most
// recent" would do for reopening, but not for answering "browser storage",
// which has to mean no folder without throwing the list away.

const HANDLE_DB_NAME = "websidian-local-fs";
const HANDLE_DB_VERSION = 2;
/** v1: a single record keyed "root". Read once, on upgrade, then left alone. */
const HANDLE_STORE = "handle";
const FOLDER_STORE = "folders";
const META_STORE = "meta";
const CURRENT_KEY = "current";

export type StoredFolder = {
  id: string;
  name: string;
  handle: FileSystemDirectoryHandle;
  lastOpenedAt: number;
};

let handleDbPromise: Promise<IDBDatabase> | null = null;

function openHandleDb(): Promise<IDBDatabase> {
  if (!isBrowser()) {
    return Promise.reject(new Error("IndexedDB is only available in the browser."));
  }
  if (handleDbPromise) return handleDbPromise;
  handleDbPromise = new Promise((resolve, reject) => {
    const req = indexedDB.open(HANDLE_DB_NAME, HANDLE_DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      const tx = req.transaction;
      if (!db.objectStoreNames.contains(HANDLE_STORE)) {
        db.createObjectStore(HANDLE_STORE, { keyPath: "id" });
      }
      if (!db.objectStoreNames.contains(FOLDER_STORE)) {
        db.createObjectStore(FOLDER_STORE, { keyPath: "id" });
      }
      if (!db.objectStoreNames.contains(META_STORE)) {
        db.createObjectStore(META_STORE, { keyPath: "id" });
      }
      // The one folder a v1 install had becomes the first entry in the list,
      // and stays current — upgrading should not log anyone out of their own
      // vault. Inside the upgrade transaction, so a browser that dies
      // mid-upgrade retries the whole thing rather than landing on a v2
      // database with nothing in it.
      if (tx) migrateV1Handle(tx);
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error("Failed to open IndexedDB."));
  });
  return handleDbPromise;
}

function migrateV1Handle(tx: IDBTransaction): void {
  const old = tx.objectStore(HANDLE_STORE).get("root");
  old.onsuccess = () => {
    const rec = old.result as { handle?: FileSystemDirectoryHandle } | undefined;
    if (!rec?.handle) return;
    const folder: StoredFolder = {
      id: newFolderId(),
      name: rec.handle.name,
      handle: rec.handle,
      lastOpenedAt: Date.now(),
    };
    tx.objectStore(FOLDER_STORE).put(folder);
    tx.objectStore(META_STORE).put({ id: CURRENT_KEY, folderId: folder.id });
    tx.objectStore(HANDLE_STORE).delete("root");
  };
}

function newFolderId(): string {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

function promisify<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error("IndexedDB request failed."));
  });
}

/** Every folder this browser has opened, in no particular order. */
export async function listStoredFolders(): Promise<StoredFolder[]> {
  if (!isBrowser()) return [];
  const db = await openHandleDb();
  const store = db.transaction(FOLDER_STORE, "readonly").objectStore(FOLDER_STORE);
  const all = await promisify(store.getAll() as IDBRequest<StoredFolder[]>);
  return all.filter((f) => f && f.handle && typeof f.id === "string");
}

export async function loadStoredFolder(id: string): Promise<StoredFolder | null> {
  if (!isBrowser()) return null;
  const db = await openHandleDb();
  const store = db.transaction(FOLDER_STORE, "readonly").objectStore(FOLDER_STORE);
  const rec = await promisify(store.get(id) as IDBRequest<StoredFolder | undefined>);
  return rec?.handle ? rec : null;
}

/** Which folder the workspace was last in, or null for browser storage. */
export async function loadCurrentFolderId(): Promise<string | null> {
  if (!isBrowser()) return null;
  const db = await openHandleDb();
  const store = db.transaction(META_STORE, "readonly").objectStore(META_STORE);
  const rec = await promisify(
    store.get(CURRENT_KEY) as IDBRequest<{ folderId: string | null } | undefined>,
  );
  return rec?.folderId ?? null;
}

export async function saveCurrentFolderId(id: string | null): Promise<void> {
  const db = await openHandleDb();
  const store = db.transaction(META_STORE, "readwrite").objectStore(META_STORE);
  await promisify(store.put({ id: CURRENT_KEY, folderId: id }));
}

/**
 * Add a freshly picked folder to the list, or bump the one that is already
 * there. Identity is `isSameEntry`, not the name: two folders can be called
 * "Notes" and the same folder can be picked twice, and a list that grew a
 * duplicate row every time you re-picked would be worse than no list.
 */
export async function rememberFolder(
  handle: FileSystemDirectoryHandle,
): Promise<StoredFolder> {
  const existing = await listStoredFolders();
  let match: StoredFolder | null = null;
  for (const folder of existing) {
    try {
      if (await folder.handle.isSameEntry(handle)) {
        match = folder;
        break;
      }
    } catch {
      // A handle that can't answer is one we can't match — treat it as other.
    }
  }
  // The fresh handle replaces the stored one even on a match: the old one may
  // be the one whose permission has lapsed, and this is the one just granted.
  const folder: StoredFolder = {
    id: match?.id ?? newFolderId(),
    name: handle.name,
    handle,
    lastOpenedAt: Date.now(),
  };
  const db = await openHandleDb();
  const store = db.transaction(FOLDER_STORE, "readwrite").objectStore(FOLDER_STORE);
  await promisify(store.put(folder));
  return folder;
}

/** Record that `id` was just opened, so it sorts to the front next time. */
export async function touchStoredFolder(id: string): Promise<void> {
  const folder = await loadStoredFolder(id);
  if (!folder) return;
  const db = await openHandleDb();
  const store = db.transaction(FOLDER_STORE, "readwrite").objectStore(FOLDER_STORE);
  await promisify(store.put({ ...folder, lastOpenedAt: Date.now() }));
}

/** Drop one folder from the list. The folder itself is untouched. */
export async function forgetStoredFolder(id: string): Promise<void> {
  // One transaction per request, deliberately, like everything else here: an
  // IndexedDB transaction closes once control returns to the event loop with
  // nothing outstanding, so a second awaited request inside one is a race
  // against its own commit.
  const db = await openHandleDb();
  await promisify(
    db.transaction(FOLDER_STORE, "readwrite").objectStore(FOLDER_STORE).delete(id),
  );
  if ((await loadCurrentFolderId()) === id) await saveCurrentFolderId(null);
}

/** Forget every folder — what "start over" means. No files are touched. */
export async function clearStoredFolders(): Promise<void> {
  const db = await openHandleDb();
  await promisify(
    db.transaction(FOLDER_STORE, "readwrite").objectStore(FOLDER_STORE).clear(),
  );
  await saveCurrentFolderId(null);
}

/**
 * Whether write access to `handle` is already trusted (no user gesture
 * needed to use it) — Chromium remembers a grant across reloads for a
 * handle that round-tripped through IndexedDB, at least until the browser
 * decides otherwise, so this checks rather than assumes.
 */
export async function queryHandlePermission(
  handle: FileSystemDirectoryHandle,
): Promise<PermissionState> {
  return handle.queryPermission({ mode: "readwrite" });
}

/**
 * Ask the browser to (re-)grant write access. Must be called from inside a
 * user gesture (a click handler) — the browser silently denies it otherwise.
 */
export async function requestHandlePermission(
  handle: FileSystemDirectoryHandle,
): Promise<PermissionState> {
  return handle.requestPermission({ mode: "readwrite" });
}
