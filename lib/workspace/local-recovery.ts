/**
 * Getting the local workspace back when it will not open.
 *
 * The local workspace is put together from state the browser kept: which store
 * was chosen, the folders it has opened, the view it was left in, the app's
 * settings, a search index. When any of that is in a shape this version of the
 * app does not expect — written by an older build, half-written by a tab that
 * died — opening stops: an exception, or a promise that never settles and a
 * skeleton that never goes. Nothing on screen offers a way out, and the state
 * that causes it is still there on the next visit.
 *
 * So the moment opening is judged to have failed, the state is thrown away and
 * the page starts over from the one question that needs nothing stored: where
 * should these notes live. Two steps, because the second costs more:
 *
 * 1. The local workspace's own state — the store choice, which folder was
 *    current, the last note and view, the search index (a cache, rebuilt on
 *    demand).
 * 2. If that was not enough (opening fails again soon after): every remembered
 *    folder, and the app's settings in this browser as well.
 *
 * Never the notes. Browser storage's notes (`websidian-local`), edits waiting
 * to go to GitHub (`axisnote-outbox`) and unsaved drafts are what someone
 * would lose, not state; a folder on disk is not ours to touch at all.
 *
 * After a third failure in a row it stops reloading and says so — a loop of
 * reloads would be the same dead end, only noisier.
 */

import { BRAND, storageKey } from "@/lib/branding";
import { emitToastAfterReload } from "@/components/toast";
import { browserLanguages, isLanguage, resolveLocale, translate } from "@/lib/i18n/locale";
import { LAST_WORKSPACE_KEY } from "@/lib/workspace/last-workspace";
import { LOCAL_OWNER, LOCAL_REPO } from "@/lib/workspace/workspace-ref";

export type RecoveryLevel = 1 | 2;

/** This tab's recent resets: how many, and when the run started. */
const MARK_KEY = storageKey("localRecovery");
/** Failures further apart than this are separate incidents, not a run. */
const RUN_WINDOW_MS = 5 * 60_000;

/** Kept by every reset: they hold words someone wrote, not state. */
const KEEP_PREFIXES = [storageKey("draft:"), storageKey("pendingToast"), MARK_KEY];

/** Caches only — rebuilt from the notes whenever they are needed. */
const CACHE_DATABASES = ["websidian-search"];
/** The remembered folders: shortcuts to vaults, not the vaults. */
const FOLDER_DATABASE = "websidian-local-fs";

type Mark = { count: number; at: number };

function readMark(now: number): Mark | null {
  try {
    const raw = sessionStorage.getItem(MARK_KEY);
    if (!raw) return null;
    const v = JSON.parse(raw) as Partial<Mark>;
    if (typeof v.count !== "number" || typeof v.at !== "number") return null;
    return now - v.at < RUN_WINDOW_MS ? { count: v.count, at: v.at } : null;
  } catch {
    return null;
  }
}

/**
 * The reset this failure calls for, or null when both have been tried in this
 * run already and another reload would only repeat the last one.
 */
export function nextRecoveryLevel(now = Date.now()): RecoveryLevel | null {
  const mark = readMark(now);
  const count = mark?.count ?? 0;
  if (count === 0) return 1;
  if (count === 1) return 2;
  return null;
}

/** Forget the run, so the next failure starts again from the light reset. */
export function clearRecoveryMark(): void {
  try {
    sessionStorage.removeItem(MARK_KEY);
  } catch {}
}

function bumpMark(now: number): void {
  const mark = readMark(now);
  try {
    sessionStorage.setItem(
      MARK_KEY,
      JSON.stringify({ count: (mark?.count ?? 0) + 1, at: mark?.at ?? now }),
    );
  } catch {}
}

function kept(key: string): boolean {
  return KEEP_PREFIXES.some((p) => key.startsWith(p));
}

/** The keys a reset at `level` removes from `keys`. Exported for the tests. */
export function keysToClear(keys: readonly string[], level: RecoveryLevel): string[] {
  const local = `${LOCAL_OWNER}/${LOCAL_REPO}`;
  return keys.filter((key) => {
    if (kept(key)) return false;
    // The store choice, and the view the local workspace was left in.
    if (key === storageKey("localBackend")) return true;
    if (key.startsWith(BRAND.storagePrefix) && key.includes(local)) return true;
    if (level === 2) return key.startsWith(BRAND.storagePrefix) || key.startsWith("vaulter:");
    return false;
  });
}

function storageKeys(storage: Storage): string[] {
  const keys: string[] = [];
  for (let i = 0; i < storage.length; i++) {
    const key = storage.key(i);
    if (key !== null) keys.push(key);
  }
  return keys;
}

/**
 * Ask for a database to be deleted, without waiting on it. A connection this
 * page still holds blocks the delete until the page goes — which it is about
 * to — and the browser finishes it then, before the next page can open it.
 */
function deleteDatabase(name: string): Promise<void> {
  return new Promise((resolve) => {
    try {
      const req = indexedDB.deleteDatabase(name);
      req.onsuccess = () => resolve();
      req.onerror = () => resolve();
      req.onblocked = () => resolve();
    } catch {
      resolve();
    }
    // Never hold the reset up on it.
    setTimeout(resolve, 1500);
  });
}

/** Throw away the local workspace's state at `level` (see the top). */
export async function resetLocalWorkspaceState(level: RecoveryLevel): Promise<void> {
  try {
    for (const key of keysToClear(storageKeys(localStorage), level)) {
      localStorage.removeItem(key);
    }
    // The last place visited, when it was here: "/" would send us back in.
    const last = localStorage.getItem(LAST_WORKSPACE_KEY);
    if (last && last.includes(LOCAL_OWNER)) localStorage.removeItem(LAST_WORKSPACE_KEY);
  } catch {}
  if (level === 2) {
    try {
      for (const key of storageKeys(sessionStorage)) {
        if (!kept(key)) sessionStorage.removeItem(key);
      }
    } catch {}
  }
  const databases = [...CACHE_DATABASES, ...(level === 2 ? [FOLDER_DATABASE] : [])];
  if (typeof indexedDB !== "undefined") await Promise.all(databases.map(deleteDatabase));
  if (level === 1) {
    // Which folder was current lives in the folders' own database; the list
    // stays (it is one click back into a vault), the pointer goes.
    try {
      const { saveCurrentFolderId } = await import("@/lib/workspace/local-store-fs");
      await Promise.race([
        saveCurrentFolderId(null),
        new Promise((resolve) => setTimeout(resolve, 1500)),
      ]);
    } catch {}
  }
}

/** The language to speak in while recovering — no provider is guaranteed here. */
export function recoveryLocale() {
  let language: unknown = "auto";
  try {
    language = localStorage.getItem(storageKey("language")) ?? "auto";
  } catch {}
  return resolveLocale(isLanguage(language) ? language : "auto", browserLanguages());
}

/**
 * Opening the local workspace failed: reset and start again at the store
 * question. Returns false — without reloading — when both resets have already
 * been tried in this run, so the caller can show the way out by hand instead.
 */
export async function recoverLocalWorkspace(reason: unknown): Promise<boolean> {
  console.error("Local workspace failed to open; resetting its state.", reason);
  const now = Date.now();
  const level = nextRecoveryLevel(now);
  if (level === null) return false;
  // Said in the language in use before the reset, which may take the setting.
  const locale = recoveryLocale();
  bumpMark(now);
  await resetLocalWorkspaceState(level);
  emitToastAfterReload(
    "info",
    translate(locale, level === 1 ? "local.recover.reset" : "local.recover.resetAll"),
  );
  // A fresh page, not a re-render: the store module has already decided where
  // it is, and an in-memory answer from before the reset is the one to lose.
  window.location.replace("/local");
  return true;
}

/** The manual way out, once the automatic ones are spent: the full reset. */
export async function resetLocalWorkspaceByHand(): Promise<void> {
  clearRecoveryMark();
  bumpMark(Date.now());
  await resetLocalWorkspaceState(2);
  window.location.replace("/local");
}

/** How long opening may take before it counts as stuck. */
export const OPEN_TIMEOUT_MS = 15_000;

/**
 * `promise`, or a rejection once `ms` have passed without it settling. A store
 * that never answers — an IndexedDB open held up behind another tab's old
 * connection — is as unopenable as one that throws, and only a deadline tells
 * the two apart from a slow one.
 */
export function withTimeout<T>(promise: Promise<T>, ms: number, what: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`${what} did not finish in ${ms} ms`)), ms);
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (err) => {
        clearTimeout(timer);
        reject(err);
      },
    );
  });
}
