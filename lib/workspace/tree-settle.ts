/**
 * "Something was just committed" — announced by whoever committed it, heard by
 * the shell that draws the file tree.
 *
 * The shell cannot tell on its own. A save is the note view's business, an
 * import is the dialog's, a move or a delete is the file tree's, and each of
 * them finishes with its own `router.refresh()`. What they share is the thing
 * that goes wrong afterwards: GitHub serves the git data API from replicas, so
 * the read of `git/trees/<branch>` that the refresh triggers can still answer
 * with the tree from *before* the commit. One refresh lands on the old tree
 * and stops, and the sidebar stays wrong until something unrelated happens to
 * refresh it again — a focus change, a pull, the Refresh action.
 *
 * `components/note-view.tsx` already solves this for the note's own body, by
 * keeping what it committed as the base and reconciling when the refetch
 * catches up. The tree had nothing of the sort. Rather than give every writer
 * its own retry, they say they wrote and the shell waits for the tree to
 * change (`TREE_SETTLE_DELAYS_MS` in components/workspace-shell.tsx).
 *
 * Deliberately not a React context: the writers are spread across the tree and
 * several are not descendants of anything that could carry it, and this needs
 * to be callable from a plain async function rather than a hook.
 */

type Listener = () => void;

const listeners = new Set<Listener>();

/**
 * The tree sha a write is waiting to see replaced, and how long to keep
 * waiting. It lives here rather than in the shell because the shell does not
 * survive the write: a save navigates to the note's new path, and if the tree
 * that comes back is still the pre-write one the route can remount the shell
 * underneath — taking its pending timer with it, exactly when the waiting
 * mattered most. Kept out here, a remounted shell picks the wait back up.
 */
let awaiting: { sha: string; until: number } | null = null;

/** Start (or restart) waiting for the tree to move off `sha`. */
export function awaitTreeChange(sha: string | null, budgetMs: number): void {
  awaiting = sha === null ? null : { sha, until: Date.now() + budgetMs };
}

/** The sha still being waited on, or null when nothing is or time ran out. */
export function awaitedTree(): string | null {
  if (!awaiting) return null;
  if (Date.now() >= awaiting.until) {
    awaiting = null;
    return null;
  }
  return awaiting.sha;
}

/** Stop waiting — the tree moved, or nobody is going to. */
export function stopAwaitingTree(): void {
  awaiting = null;
}

/** When the last commit was announced. 0 when none has been. */
let lastWriteAt = 0;

/**
 * Called right after a commit lands, next to the `router.refresh()` that
 * follows it.
 *
 * The timestamp matters as much as the notification. A save navigates, and the
 * shell that was listening can be on its way out when this runs — then nobody
 * hears it and the write is forgotten, which showed up as the sidebar
 * recovering on one run and not the next from the very same delay. The next
 * shell to mount reads this instead of needing to have been there.
 */
export function workspaceWasWritten(): void {
  lastWriteAt = Date.now();
  for (const listener of [...listeners]) listener();
}

/** True when a commit was announced within `ms`. */
export function wroteWithin(ms: number): boolean {
  return lastWriteAt !== 0 && Date.now() - lastWriteAt < ms;
}

/** Subscribe. Returns the unsubscribe. */
export function onWorkspaceWritten(listener: Listener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
