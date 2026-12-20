/**
 * Which "save this note" chord a keystroke is, if any.
 *
 * Two chords mean save here: ⌘S, the one every editor has trained, and ⌘⏎,
 * the "I am done with this box" gesture every chat and comment field has
 * trained the same people to make. The rule lives here because three places
 * ask it — the editor's keymap, the title row, and the window-level catch-all
 * that keeps the browser's own Save Page dialog from ever appearing
 * (components/note-view.tsx).
 *
 * Alt disqualifies: ⌥⌘S is nobody's save, and on a Mac Alt is what changes
 * which character a key prints.
 */

export type SaveChord = "s" | "enter" | null;

export function saveChord(e: {
  key: string;
  metaKey: boolean;
  ctrlKey: boolean;
  altKey: boolean;
}): SaveChord {
  if (e.altKey) return null;
  // ⌘ on a Mac, Ctrl everywhere else — and either is accepted on either, since
  // a keyboard travels between machines more often than a habit does.
  if (!e.metaKey && !e.ctrlKey) return null;
  if (e.key === "s" || e.key === "S") return "s";
  if (e.key === "Enter") return "enter";
  return null;
}
