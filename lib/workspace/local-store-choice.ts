// Where the local workspace reads and writes, decided from what a past
// session left behind. Split out of local-store.ts's dispatcher so the rule
// itself is one function with no IndexedDB, no File System Access API and no
// module-level state — the parts that can't run under a test runner.

export type LocalBackendKind = "idb" | "fs";

/**
 * A folder this browser has opened before, as the picker and the account menu
 * see it. The handle itself stays in local-store-fs.ts; this is the part that
 * can be reasoned about (and tested) without one.
 */
export type RememberedFolder = {
  /** Stable across sessions; what `openRememberedFolder` is called with. */
  id: string;
  name: string;
  /** Epoch ms. Opening a folder bumps it, which is what orders the list. */
  lastOpenedAt: number;
};

/**
 * Most recently opened first — the order they are offered in, and the order
 * that decides which is "the current one" when nothing else says.
 *
 * Two folders opened in the same millisecond is not a real case, but a list
 * that reorders itself between renders is, so name breaks the tie.
 */
export function recentFirst(folders: readonly RememberedFolder[]): RememberedFolder[] {
  return [...folders].sort(
    (a, b) => b.lastOpenedAt - a.lastOpenedAt || a.name.localeCompare(b.name),
  );
}

/**
 * The folder to reopen: the one that was open when this browser last left,
 * if it is still remembered.
 *
 * Deliberately not "the most recent one" as a fallback. Opening a folder is
 * what makes it current, and forgetting the current one — or answering
 * "browser storage" — is a decision to not be in a folder. Promoting the
 * next one down would walk the user into a folder they never asked for,
 * which is the same silent substitution `resolveBackendChoice` refuses to
 * make below.
 */
export function currentFolder(
  folders: readonly RememberedFolder[],
  currentId: string | null,
): RememberedFolder | null {
  if (!currentId) return null;
  return folders.find((f) => f.id === currentId) ?? null;
}

/** The ones worth offering as a switch: everything but the one already open. */
export function otherFolders(
  folders: readonly RememberedFolder[],
  currentId: string | null,
): RememberedFolder[] {
  return recentFirst(folders).filter((f) => f.id !== currentId);
}

/** What the user last chose, as persisted. `null` = never answered. */
export type StoredChoice = LocalBackendKind | null;

/** A folder handle recovered from a past session, and whether it still works. */
export type PersistedHandleState = {
  name: string;
  /** `requestPermission`'s states; only "granted" can be used without a click. */
  permission: "granted" | "prompt" | "denied";
} | null;

export type BackendChoice = {
  kind: LocalBackendKind;
  folderName: string | null;
  /**
   * A folder from a past session that needs a click to resume. The picker
   * offers it; nothing can resume it on load, because the browser only
   * re-grants folder permission from a real user gesture.
   */
  pendingReconnectName: string | null;
  /**
   * Whether the workspace may open. False means the picker asks first — the
   * point being that browser storage is somewhere you go on purpose, not
   * somewhere you end up because nothing else was configured.
   */
  chosen: boolean;
};

/**
 * Decide where to open, in order:
 *
 * 1. A linked folder whose permission is still granted — reopen it. Coming
 *    back to /local should land you in the folder you were in, with nothing
 *    to click.
 * 2. A linked folder that lost its grant — stay put, but name it, so the
 *    picker can offer the one click that brings it back.
 * 3. No folder, but browser storage was chosen before — honour that.
 * 4. Nothing — ask.
 *
 * A stored "fs" choice with no usable handle deliberately does *not* count as
 * chosen: the choice was a particular folder, and without it there is nothing
 * to honour. Falling through to browser storage there would be exactly the
 * silent substitution this whole rule exists to prevent.
 */
export function resolveBackendChoice(
  handle: PersistedHandleState,
  stored: StoredChoice,
): BackendChoice {
  if (handle && handle.permission === "granted") {
    return {
      kind: "fs",
      folderName: handle.name,
      pendingReconnectName: null,
      chosen: true,
    };
  }
  return {
    kind: "idb",
    folderName: null,
    pendingReconnectName: handle ? handle.name : null,
    chosen: stored === "idb",
  };
}
