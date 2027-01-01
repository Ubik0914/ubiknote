// Client-side storage for the local (no-GitHub, no-sign-in) workspace at `/local`.
// This module is the storage boundary for the local workspace the way
// `lib/workspace/file-api.ts` is for the GitHub-backed workspace — but every call
// runs in the browser and never touches the network.
//
// It's a dispatcher over two backends, not a store itself:
//  - A real folder on disk (local-store-fs.ts), via the File System Access
//    API — Chromium only. Notes are the actual files; editing one here
//    changes the same file another app on the machine would see. This is
//    what the workspace asks for first.
//  - IndexedDB (local-store-idb.ts) — a copy of every note, private to this
//    browser on this device, and entered only when the user says so.
//
// IndexedDB used to be the silent default: open /local and you were already
// writing notes into browser storage, which a cleared cache erases and no
// other program on the machine can see. Nobody chose that, they just landed
// in it. So a backend is now *chosen* — see `chosen` below — and until one is,
// the workspace shows the picker instead of a tree.
//
// Every function below (listFiles, putFile, ...) keeps the exact name and
// signature the original IndexedDB-only module had, so every existing caller
// — file-api.ts, save-note.ts, the /local route, the command palette, ... —
// needs no changes at all and stays unaware a second backend exists. The
// dispatcher is also the one place the store-changed event fires, so it fires
// exactly once per mutation regardless of which backend handled it (see
// lib/workspace/local-store-types.ts for why the backends themselves don't).

import { storageKey } from "@/lib/branding";
import * as idbBackend from "@/lib/workspace/local-store-idb";
import {
  clearStoredFolders,
  createFsBackend,
  forgetStoredFolder,
  isFolderPickerSupported,
  listStoredFolders,
  loadCurrentFolderId,
  loadStoredFolder,
  queryHandlePermission,
  rememberFolder,
  requestHandlePermission,
  saveCurrentFolderId,
  touchStoredFolder,
  type StoredFolder,
} from "@/lib/workspace/local-store-fs";
import { emit } from "@/lib/workspace/events";
import { LOCAL_OWNER, LOCAL_REPO } from "@/lib/workspace/workspace-ref";
import {
  currentFolder,
  recentFirst,
  resolveBackendChoice,
  type RememberedFolder,
} from "@/lib/workspace/local-store-choice";
import type { LocalFile, LocalStoreBackend } from "@/lib/workspace/local-store-types";

export type { LocalFile } from "@/lib/workspace/local-store-types";
export { isFolderPickerSupported } from "@/lib/workspace/local-store-fs";

function isBrowser(): boolean {
  return typeof window !== "undefined";
}

/**
 * Fired after any mutation so the (client-rendered) sidebar tree can re-read the
 * workspace and stay in sync — the local workspace has no server refresh to fall
 * back on the way the GitHub workspace does.
 *
 * Declared in `lib/workspace/events.ts` with the app's other events; it had its
 * own `local-workspace:` prefix and its own exported name string, which is two
 * conventions where one will do (#474).
 */
function notifyChange(): void {
  emit("store-changed");
}

/** The same, after notes were written: those that are open elsewhere are read again. */
function notifyWritten(paths: readonly string[] | "all"): void {
  notifyChange();
  emit("notes-written", { owner: LOCAL_OWNER, repo: LOCAL_REPO, paths });
}

export type { LocalBackendKind, RememberedFolder } from "@/lib/workspace/local-store-choice";
import type { LocalBackendKind } from "@/lib/workspace/local-store-choice";

export type LocalBackendInfo = {
  kind: LocalBackendKind;
  /** Name of the linked folder, when `kind === "fs"`. */
  folderName: string | null;
  /**
   * The folder the workspace is in — or the one it would be in, when that
   * folder is waiting for its permission back. Set whenever there is a current
   * folder at all, so `otherFolders` can leave it out of the switch list
   * either way rather than offering it twice.
   */
  folderId: string | null;
  /**
   * Every folder this browser has opened, most recent first, so the picker and
   * the account menu can offer a switch instead of the OS dialog. Includes the
   * one that is open now; `folderId` says which that is.
   */
  folders: RememberedFolder[];
  /**
   * Name of a previously linked folder that needs a click to resume — set
   * only while `kind === "idb"`. `requestPermission` needs a real user
   * gesture, so reconnecting can't happen silently on load even when a
   * handle survived from a past session.
   */
  pendingReconnectName: string | null;
  /**
   * Whether this backend is where the user asked to be, rather than where
   * they ended up. False on a first visit and after the linked folder is
   * forgotten; the workspace shows the picker until it is true. `kind` alone
   * can't answer this, because unchosen and chosen-browser-storage are the
   * same backend.
   */
  chosen: boolean;
  /** False until the persisted-handle check has run, so the UI can wait. */
  resolved: boolean;
};

// Remembers "browser storage, on purpose" across reloads. The linked folder
// needs no equivalent — the persisted handle *is* the record that one was
// picked. localStorage rather than the handle DB because it is read on the
// first paint, and an absent or unreadable value simply means "not chosen
// yet", which is the safe answer.
const CHOICE_KEY = storageKey("localBackend");

function readStoredChoice(): LocalBackendKind | null {
  if (!isBrowser()) return null;
  try {
    const raw = localStorage.getItem(CHOICE_KEY);
    return raw === "idb" || raw === "fs" ? raw : null;
  } catch {
    return null;
  }
}

function writeStoredChoice(kind: LocalBackendKind | null): void {
  if (!isBrowser()) return;
  try {
    if (kind === null) localStorage.removeItem(CHOICE_KEY);
    else localStorage.setItem(CHOICE_KEY, kind);
  } catch {
    // Private mode / blocked storage: the choice just won't survive a reload.
  }
}

let active: LocalStoreBackend = idbBackend;

// `useSyncExternalStore` (see sidebar-account-menu.tsx) requires its snapshot
// getter to return a *stable reference* when nothing has changed — a fresh
// object literal on every call reads as "changed every render" and free-runs
// the component. So this is the one object mutated (by replacement) whenever
// backend state actually changes, and getBackendInfo() below just returns it
// as-is.
let backendInfo: LocalBackendInfo = {
  kind: "idb",
  folderName: null,
  folderId: null,
  folders: [],
  pendingReconnectName: null,
  chosen: false,
  resolved: false,
};

const backendListeners = new Set<() => void>();

/** Subscribe to backend changes (connect/disconnect/reconnect), not file content. */
export function onBackendChange(listener: () => void): () => void {
  backendListeners.add(listener);
  return () => backendListeners.delete(listener);
}

function setBackend(
  kind: LocalBackendKind,
  backend: LocalStoreBackend,
  folder: { id: string; name: string } | null,
) {
  active = backend;
  dropSnapshot();
  backendInfo = {
    kind,
    folderName: folder?.name ?? null,
    folderId: folder?.id ?? null,
    folders: backendInfo.folders,
    pendingReconnectName: null,
    chosen: true,
    resolved: true,
  };
  for (const l of backendListeners) l();
  notifyChange();
}

/** Re-read the remembered folders and hand the UI the new list. */
async function refreshFolders(): Promise<StoredFolder[]> {
  let stored: StoredFolder[] = [];
  try {
    stored = await listStoredFolders();
  } catch {
    // Unreadable folder list: offer none rather than failing the workspace.
  }
  patchInfo({
    folders: recentFirst(
      stored.map(({ id, name, lastOpenedAt }) => ({ id, name, lastOpenedAt })),
    ),
  });
  return stored;
}

function patchInfo(patch: Partial<LocalBackendInfo>) {
  backendInfo = { ...backendInfo, ...patch };
  for (const l of backendListeners) l();
}

// On first use in the browser, work out where this workspace already belongs.
// A folder linked in an earlier session whose permission is still "granted"
// resumes immediately — Chromium persists that trust across reloads — so
// coming back to /local just reopens the folder you were in. Anything else
// surfaces the folder's name so the picker can offer a one-click reconnect:
// `requestPermission` needs a real user gesture, so a handle that survived
// but lost its grant cannot resume on load however much we would like it to.
//
// With no folder at all, the stored choice decides: browser storage if that
// is what the user picked last time, otherwise nothing is chosen and the
// picker asks.
let checkedPersisted: Promise<void> | null = null;
function checkPersistedHandleOnce(): Promise<void> {
  if (!isBrowser()) return Promise.resolve();
  if (!checkedPersisted) {
    checkedPersisted = (async () => {
      let current: StoredFolder | null = null;
      let permission: "granted" | "prompt" | "denied" = "prompt";
      try {
        const stored = await refreshFolders();
        const id = await loadCurrentFolderId();
        const picked = currentFolder(stored, id);
        current = picked ? stored.find((f) => f.id === picked.id) ?? null : null;
        if (current) permission = await queryHandlePermission(current.handle);
      } catch {
        // Corrupt/unreadable handles — decide as if there were none.
        current = null;
      }
      const choice = resolveBackendChoice(
        current ? { name: current.name, permission } : null,
        readStoredChoice(),
      );
      if (choice.kind === "fs" && current) {
        setBackend("fs", createFsBackend(current.handle), current);
        return;
      }
      patchInfo({
        kind: choice.kind,
        folderName: choice.folderName,
        // Kept even here, where the workspace is in browser storage: the
        // folder waiting for its permission back is still "the current one",
        // and the menu offers it as a reconnect rather than as one more
        // folder to switch to.
        folderId: current?.id ?? null,
        pendingReconnectName: choice.pendingReconnectName,
        chosen: choice.chosen,
        resolved: true,
      });
    })();
  }
  return checkedPersisted;
}
if (isBrowser()) void checkPersistedHandleOnce();

export function getBackendInfo(): LocalBackendInfo {
  return backendInfo;
}

/** Open the OS folder picker and switch to it. Rejects if the user cancels. */
export async function connectFolder(): Promise<void> {
  if (!isFolderPickerSupported()) {
    throw new Error("This browser can't open a folder on your device.");
  }
  const handle = await window.showDirectoryPicker({ mode: "readwrite" });
  const folder = await rememberFolder(handle);
  await saveCurrentFolderId(folder.id);
  writeStoredChoice("fs");
  await refreshFolders();
  setBackend("fs", createFsBackend(handle), folder);
}

/**
 * Switch to a folder this browser has opened before — the whole point of
 * keeping the list. Returns false, without throwing, when the folder is gone
 * or the user declines the permission prompt, so a caller can just no-op.
 *
 * Must be called from a click handler: a handle whose grant has lapsed needs
 * `requestPermission`, and the browser only honours that inside a gesture.
 * One that is still granted goes straight through, with no prompt at all.
 */
export async function openRememberedFolder(id: string): Promise<boolean> {
  const folder = await loadStoredFolder(id);
  if (!folder) {
    await refreshFolders();
    return false;
  }
  let state = await queryHandlePermission(folder.handle);
  if (state !== "granted") state = await requestHandlePermission(folder.handle);
  if (state !== "granted") return false;
  await touchStoredFolder(folder.id);
  await saveCurrentFolderId(folder.id);
  writeStoredChoice("fs");
  await refreshFolders();
  setBackend("fs", createFsBackend(folder.handle), folder);
  return true;
}

/** Drop one folder from the remembered list. Nothing on disk is touched. */
export async function forgetRememberedFolder(id: string): Promise<void> {
  await forgetStoredFolder(id);
  await refreshFolders();
  if (backendInfo.folderId === id) {
    writeStoredChoice(null);
    active = idbBackend;
    dropSnapshot();
    patchInfo({
      kind: "idb",
      folderName: null,
      folderId: null,
      pendingReconnectName: null,
      chosen: false,
    });
  }
}

/**
 * Take browser storage deliberately — the answer to the picker's second
 * option, and the only way into IndexedDB. Recorded, so the question is asked
 * once rather than on every visit.
 */
export function chooseBrowserStorage(): void {
  writeStoredChoice("idb");
  setBackend("idb", idbBackend, null);
  void saveCurrentFolderId(null);
}

/**
 * Resume the folder linked in an earlier session. Must be called from a click
 * handler (see requestHandlePermission). Returns false — without throwing —
 * when there's nothing to reconnect to or the user declines the permission
 * prompt, so callers can just no-op rather than handle a rejection.
 */
export async function reconnectFolder(): Promise<boolean> {
  const id = await loadCurrentFolderId();
  if (!id) {
    patchInfo({ pendingReconnectName: null });
    return false;
  }
  return openRememberedFolder(id);
}

/**
 * Switch back to the browser-only store.
 *
 * The folder stays in the remembered list — it used to be forgotten outright,
 * which made "use browser storage instead" a one-way door you paid for with
 * the OS picker. Only the pointer to it is cleared, so the workspace does not
 * reopen it on the next load, and it is one click away in the menu.
 */
export async function disconnectFolder(): Promise<void> {
  await saveCurrentFolderId(null);
  chooseBrowserStorage();
}

/**
 * Forget which backend was chosen, without touching either one's contents, so
 * the picker asks again. What the account menu's "Choose where notes live"
 * does.
 */
export async function forgetBackendChoice(): Promise<void> {
  await saveCurrentFolderId(null);
  writeStoredChoice(null);
  active = idbBackend;
  dropSnapshot();
  patchInfo({
    kind: "idb",
    folderName: null,
    folderId: null,
    pendingReconnectName: null,
    chosen: false,
    resolved: true,
  });
}

/**
 * Forget every folder this browser has opened. Nothing on disk is touched —
 * this empties the list of shortcuts, not the vaults they point at.
 */
export async function forgetAllFolders(): Promise<void> {
  await clearStoredFolders();
  await refreshFolders();
  await forgetBackendChoice();
}

// ─── Delegated storage API — same names/signatures every caller already uses ─

// ─── The workspace snapshot ────────────────────────────────────────────────
//
// Opening the workspace asks for its whole contents several times at once —
// the tree, the home's note list, its dates and its activity, the open note's
// link targets — and, on a linked folder, every one of those used to walk the
// folder and read every file again. With a thousand notes that was seconds per
// read, four of them per page, and again after every autosave.
//
// So the dispatcher keeps the last full read and shares it:
//  - Concurrent reads share one walk (the in-flight promise).
//  - A finished read answers every later one until something changes.
//  - This app's own writes patch it in place — a save does not cost a walk.
//    A write that lands while a read is in flight drops that read instead, so
//    a read from before the write is never kept as the snapshot.
//  - A linked folder can be changed by any other program on the machine, and
//    browser storage by this app in another tab, so coming back to the tab
//    drops it and announces a change; the next read walks again (cheaply on a
//    folder — unchanged files are not re-read, see local-store-fs.ts).
// Callers get copies, so nothing they do to an array reaches the snapshot.

let filesSnap: LocalFile[] | null = null;
let pathsSnap: string[] | null = null;
let filesInflight: Promise<LocalFile[]> | null = null;
let pathsInflight: Promise<string[]> | null = null;
/** Bumped whenever the snapshot is dropped, so a read started before is not kept. */
let generation = 0;

function dropSnapshot(): void {
  generation += 1;
  filesSnap = null;
  pathsSnap = null;
  filesInflight = null;
  pathsInflight = null;
  mediaSnap = null;
}

/** The attachments' paths, kept like the notes' (read once, patched on write). */
let mediaSnap: string[] | null = null;

async function mediaPaths(): Promise<string[]> {
  if (mediaSnap) return mediaSnap;
  const gen = generation;
  const read = await active.listMediaPaths().catch(() => [] as string[]);
  if (gen === generation) mediaSnap = read;
  return read;
}

/**
 * Apply one of this app's own writes to the snapshot — or, if a read is
 * under way, drop it, since that read may or may not have seen the write.
 */
function patchSnapshot(patch: (files: LocalFile[] | null, paths: string[] | null) => void): void {
  if (filesInflight || pathsInflight) {
    dropSnapshot();
    return;
  }
  patch(filesSnap, pathsSnap);
}

if (isBrowser()) {
  const onReturn = () => {
    if (document.visibilityState !== "visible" || !backendInfo.chosen) return;
    dropSnapshot();
    notifyChange();
  };
  document.addEventListener("visibilitychange", onReturn);
}

export async function listFiles(): Promise<LocalFile[]> {
  if (filesSnap) return filesSnap.slice();
  if (!filesInflight) {
    const gen = generation;
    const read = active.listFiles();
    filesInflight = read;
    read.then(
      (files) => {
        if (gen !== generation) return;
        filesSnap = files;
        pathsSnap = files.map((f) => f.path);
        filesInflight = null;
      },
      () => {
        if (gen === generation) filesInflight = null;
      },
    );
  }
  return (await filesInflight).slice();
}

/**
 * Every path in the workspace: the notes, then the attachments — which is
 * what lets an `![[embed]]` resolve, and what the tree shows (under `.media/`,
 * hidden with the other dot-folders unless the tree is set to show them).
 */
/** The text files directly inside `dir`, hidden folders included (see LocalStoreBackend). */
export async function listDirFiles(dir: string): Promise<string[]> {
  return active.listDirFiles(dir);
}

export async function listPaths(): Promise<string[]> {
  const [notes, media] = await Promise.all([listNotePaths(), mediaPaths()]);
  return media.length === 0 ? notes : [...notes, ...media.filter((p) => !notes.includes(p))];
}

async function listNotePaths(): Promise<string[]> {
  if (pathsSnap) return pathsSnap.slice();
  // A full read already on its way carries the paths too: no second walk.
  if (filesInflight) return (await filesInflight).map((f) => f.path);
  if (!pathsInflight) {
    const gen = generation;
    const read = active.listPaths();
    pathsInflight = read;
    read.then(
      (paths) => {
        if (gen !== generation) return;
        pathsSnap = paths;
        pathsInflight = null;
      },
      () => {
        if (gen === generation) pathsInflight = null;
      },
    );
  }
  return (await pathsInflight).slice();
}

export async function getFile(path: string): Promise<string | null> {
  return active.getFile(path);
}

/** Writes an attachment (lib/workspace/media.ts) and announces it. */
export async function putMedia(path: string, data: Blob): Promise<void> {
  await active.putMedia(path, data);
  if (mediaSnap && !mediaSnap.includes(path)) mediaSnap = [...mediaSnap, path];
  notifyChange();
}

/** An attachment's bytes, or null when there is none at `path`. */
export async function getMedia(path: string): Promise<Blob | null> {
  return active.getMedia(path);
}

export async function putFile(path: string, content: string): Promise<void> {
  await active.putFile(path, content);
  patchSnapshot((files, paths) => {
    const entry: LocalFile = { path, content, updatedAt: Date.now() };
    if (files) {
      const i = files.findIndex((f) => f.path === path);
      filesSnap = i >= 0 ? files.map((f, j) => (j === i ? entry : f)) : [...files, entry];
    }
    if (paths && !paths.includes(path)) pathsSnap = [...paths, path];
  });
  notifyWritten([path]);
}

export async function fileExists(path: string): Promise<boolean> {
  return active.fileExists(path);
}

export async function deleteFile(path: string): Promise<void> {
  await active.deleteFile(path);
  patchSnapshot((files, paths) => {
    if (files) filesSnap = files.filter((f) => f.path !== path);
    if (paths) pathsSnap = paths.filter((p) => p !== path);
  });
  if (mediaSnap) mediaSnap = mediaSnap.filter((p) => p !== path);
  notifyChange();
}

export async function deleteDir(dirPath: string): Promise<void> {
  await active.deleteDir(dirPath);
  dropSnapshot();
  notifyChange();
}

export async function moveDir(
  oldDir: string,
  newDir: string,
): Promise<Array<[string, string]>> {
  const moved = await active.moveDir(oldDir, newDir);
  dropSnapshot();
  notifyWritten("all");
  return moved;
}

export async function renameFile(oldPath: string, newPath: string): Promise<void> {
  await active.renameFile(oldPath, newPath);
  // The file's content is unchanged; its time is the rename's.
  patchSnapshot((files, paths) => {
    if (files) {
      filesSnap = files
        .filter((f) => f.path !== newPath)
        .map((f) => (f.path === oldPath ? { ...f, path: newPath, updatedAt: Date.now() } : f));
    }
    if (paths) pathsSnap = [...paths.filter((p) => p !== oldPath && p !== newPath), newPath];
  });
  notifyWritten([oldPath, newPath]);
}

/**
 * Seed the welcome note the first time the workspace is opened. Only into
 * browser storage the user actually chose — a linked real folder is never
 * auto-seeded, so pointing the workspace at an existing folder never writes
 * anything the user didn't ask for, and neither does merely looking at the
 * picker.
 */
export async function seedIfEmpty(): Promise<void> {
  if (backendInfo.kind !== "idb" || !backendInfo.chosen) return;
  await idbBackend.seedIfEmpty();
  dropSnapshot();
  notifyChange();
}
