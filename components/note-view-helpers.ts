// Small view helpers extracted from note-view.tsx (#168): the read-view block
// locator and the autosave status copy. Kept out of the component so the
// pure status logic can be unit-tested.

import { isBodyDirty } from "@/lib/markdown/dirty";
import { deriveNoteName } from "@/lib/workspace/path";

/**
 * The rendered element with the greatest `data-line` that is still ≤ `line`
 * — i.e. the block at or just before a 1-based source line. Used to scroll the
 * read view to a search result whose exact line may fall inside a block that
 * only tags its first line.
 */
export function nearestBlockAtOrBefore(
  container: HTMLElement,
  line: number,
): HTMLElement | null {
  let best: HTMLElement | null = null;
  let bestLine = -1;
  for (const el of container.querySelectorAll<HTMLElement>("[data-line]")) {
    const n = Number(el.getAttribute("data-line"));
    if (!Number.isFinite(n) || n > line) continue;
    if (n > bestLine) {
      bestLine = n;
      best = el;
    }
  }
  return best;
}

/**
 * Whether a debounced autosave should be scheduled for the current buffer.
 * Autosave only ever *updates* a note that already exists:
 * - autosave turned off (`delayMs` 0) → no. Some people want the only commit
 *   to be the one they asked for; before, the slider bottomed out at a second
 *   and there was no way to say it.
 * - not `dirty` (buffer matches the last-saved body) → no.
 * - `needsName` (a draft still awaiting a name) → no.
 * - any draft (`draftMode`) → no. A note's first commit is the one that
 *   creates it in the repository, and that is the user's call, not a timer's.
 *   Quick-capture (inbox) drafts used to be the exception — they arrive with a
 *   timestamped path, so nothing blocked a silent create — but that meant a
 *   page you opened and typed one word into was already a commit, whether or
 *   not you meant to keep it. Now every note is created by an explicit save,
 *   and autosave takes over from there.
 */
export function shouldAutosave(opts: {
  needsName: boolean;
  dirty: boolean;
  draftMode: boolean;
  /** The configured interval. 0 means autosave is off. */
  delayMs?: number;
}): boolean {
  if (opts.delayMs === 0) return false;
  if (opts.needsName || !opts.dirty) return false;
  if (opts.draftMode) return false;
  return true;
}

/**
 * Where an explicit save should write, and the title the note adopts on the
 * way — so a quick-capture (inbox) draft is created under a name taken from
 * its first line rather than under the timestamped placeholder it was opened
 * with, and without a rename commit a moment later to correct it.
 *
 * - A draft whose name was decided before it opened (`fixedName`) — today's
 *   note, whose filename *is* the date: untouched. Deriving a name from the
 *   first line would file 2026-10-19.md under whatever the first sentence
 *   happened to say, and tomorrow it would not be found.
 * - An existing note, or a folder draft (which is named through the prompt
 *   instead): untouched, `path` as given. Saving never renames something that
 *   already exists; only `commitTitle`/`beginLeave` do, on blur/leave.
 * - An inbox draft with a manually-edited title (`titleDirty`): honor it.
 * - An inbox draft with no title yet: derive one from the body's first line,
 *   or fall back to `path` (the timestamped placeholder) when there isn't one.
 */
export function saveTarget(opts: {
  draftMode: boolean;
  inbox: boolean;
  /** The path was decided before the draft opened and must not move. */
  fixedName?: boolean;
  titleDirty: boolean;
  titleDraft: string;
  draft: string;
  path: string;
  pathForName: (name: string) => string;
}): { path: string; derivedTitle?: string } {
  if (opts.fixedName) return { path: opts.path };
  if (!(opts.draftMode && opts.inbox)) return { path: opts.path };
  if (opts.titleDirty) return { path: opts.pathForName(opts.titleDraft.trim()) };
  const derived = deriveNoteName(opts.draft);
  if (derived) return { path: opts.pathForName(derived), derivedTitle: derived };
  return { path: opts.path };
}

/**
 * What to do about a save GitHub rejected because the blob SHA moved.
 *
 * - `settled` — the remote already holds what we were about to write. Nothing
 *   to commit; adopt the remote SHA and carry on.
 * - `overwrite` — the remote's *text* is still the text we started from. The
 *   SHA moved without the words changing, so saving loses nobody's work.
 * - `ask` — the remote text genuinely diverged. This is the only case worth
 *   interrupting for.
 */
export type ConflictVerdict = "settled" | "overwrite" | "ask";

/**
 * Decide a save conflict by comparing text, not SHAs.
 *
 * A 409 says the blob SHA we saved against is no longer the branch's — it does
 * not say anyone rewrote the note. An amended commit, a commit that touched
 * the file without changing its body, a save from our own other tab, and
 * GitHub's eventually-consistent reads all move the SHA over identical text,
 * and stopping to ask "overwrite?" in those cases is a prompt about nothing.
 * So the dialog is reserved for a real divergence: words on the remote that
 * saving would delete.
 *
 * `base` is the body we believe we started from (the last thing we saw saved),
 * `draft` the buffer we are trying to commit.
 */
export function resolveConflict(opts: {
  remote: string;
  base: string;
  draft: string;
}): ConflictVerdict {
  if (!isBodyDirty(opts.remote, opts.draft)) return "settled";
  if (!isBodyDirty(opts.remote, opts.base)) return "overwrite";
  return "ask";
}
