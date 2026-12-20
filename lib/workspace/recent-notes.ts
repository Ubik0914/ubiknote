// The notes you opened most recently, newest first.
//
// Per-device (localStorage), because "recent" means recent *here* — it is the
// order of your own attention, not a property of the workspace. Two readers use it:
// the search palette's "Recently opened" sort, and the editor's `[[`/`@` note
// suggestions, which follow the same setting.

import { storageKey } from "@/lib/branding";

const RECENT_NOTES_KEY = storageKey("recentNotes");
const RECENT_NOTES_MAX = 100;

/** Paths in recently-opened order — index 0 is the most recent. */
export function readRecentNotes(): string[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = localStorage.getItem(RECENT_NOTES_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((x) => typeof x === "string") : [];
  } catch {
    return [];
  }
}

/** Moves `path` to the front, keeping the list capped and free of duplicates. */
export function pushRecentNote(path: string) {
  if (typeof window === "undefined") return;
  const list = readRecentNotes().filter((p) => p !== path);
  list.unshift(path);
  try {
    localStorage.setItem(
      RECENT_NOTES_KEY,
      JSON.stringify(list.slice(0, RECENT_NOTES_MAX)),
    );
  } catch {
    // A full or unavailable storage costs the recency order, nothing more.
  }
}
