/**
 * A tiny pull-based registry for the currently-open note's *live* editor
 * buffer, so workspace-wide search can find unsaved edits in the open file.
 *
 * Deliberately a module singleton read on demand (not React state / context):
 * the editor writes its current text here on every change, but because nothing
 * subscribes, those writes never re-render anything and — critically — never
 * touch the note's dirty state. Search reads the latest value only at the
 * moment it runs. This keeps the "search is read-only" guarantee: publishing,
 * reading, and searching the live buffer all leave `dirty` untouched.
 */

export type LiveDoc = { path: string; text: string };

let current: LiveDoc | null = null;

/** Publish the open note's current buffer. Cheap; triggers no renders. */
export function setLiveDoc(path: string, text: string): void {
  current = { path, text };
}

/** Clear the registry (call when the editor unmounts). */
export function clearLiveDoc(): void {
  current = null;
}

/** Read the latest published buffer, or null when no note is open. */
export function getLiveDoc(): LiveDoc | null {
  return current;
}
