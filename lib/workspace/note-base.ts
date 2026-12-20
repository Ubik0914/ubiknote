// What an open note is *based on*.
//
// An editor buffer is only meaningful next to the version it was seeded from.
// That version is what "dirty" is measured against, and it is what a save
// claims to be replacing — the blob SHA that goes to GitHub as the guard, and
// the commit the integrity check is anchored to.
//
// The note page is a server component, so the whole note arrives again as
// props every time anything in the app calls `router.refresh()` — after a
// save, after creating a note, after the file tree reloads. The component
// stays mounted through all of it. So props are *not* the base: they are news
// about the remote, arriving at an arbitrary moment, and the base has to
// survive them.
//
// Letting props be the base cost somebody their work. Open a note, let another
// device write to it, leave the tab alone; the refresh handed the mounted note
// the new body and the new SHA, the untouched buffer now differed from the new
// body so it counted as "dirty", autosave fired — and it was guarded by the
// *new* SHA, so GitHub accepted it. The other device's edit was overwritten by
// a version of the note the person had merely been looking at.

import { isBodyDirty } from "@/lib/markdown/dirty";

export type NoteBase = {
  /** The body the buffer was seeded from. */
  body: string;
  /** Blob SHA of that body — the guard a save is made under. */
  blobSha?: string;
  /** The commit that body came from, for the save-time history check. */
  commitSha?: string;
};

export type BaseDecision =
  /**
   * Nothing to do: the same words under the same identity. The version that
   * arrived is the one we already had.
   */
  | { action: "keep" }
  /**
   * The remote moved and the buffer has edits of its own. The base stays put,
   * so the buffer keeps measuring against what it came from and the next save
   * is still guarded by that SHA — which is what makes GitHub reject it and
   * the conflict get resolved by looking at the text.
   *
   * Separate from `keep` because the two differ in what the *reader* needs to
   * know, even though the base does the same thing in both. `keep` is silence
   * because nothing happened; this is silence about somebody else's writing
   * sitting in front of a buffer that cannot show it. Told apart, the second
   * can be surfaced — a note being edited is the one case where the remote
   * version cannot simply be adopted, so it is the one case that needs saying
   * out loud rather than swapping underneath.
   */
  | { action: "hold" }
  /**
   * The same words under a new identity — our own save coming back, an amend,
   * a commit that touched the file without changing it, or GitHub's
   * eventually-consistent reads catching up. Take the new SHAs so the next
   * save is guarded against the branch's real head; leave the buffer alone.
   */
  | { action: "advance"; base: NoteBase }
  /**
   * The remote moved and there is nothing local to lose, so this simply *is*
   * the note now. The caller re-seeds the buffer as well, which is also how a
   * note being read stays up to date.
   */
  | { action: "adopt"; base: NoteBase };

/**
 * Decide what a freshly-arrived remote version means for the open buffer.
 *
 * The order matters. "Same words" is checked first, because a save coming back
 * to us must never be mistaken for somebody else's change. Then "nothing local
 * to lose". Only a buffer with real unsaved edits, facing genuinely different
 * remote words, holds its ground — and that case is the one the conflict
 * dialog exists for.
 */
export function reconcileBase({
  base,
  incoming,
  draft,
}: {
  base: NoteBase;
  incoming: NoteBase;
  draft: string;
}): BaseDecision {
  if (!isBodyDirty(incoming.body, base.body)) {
    // Nothing to learn about the text; only the identity may have moved on.
    // `base.body` is kept rather than `incoming.body` so a CRLF note holds on
    // to its own line endings — the two differ only in representation.
    const next = { ...base, ...identityOf(incoming, base) };
    if (next.blobSha === base.blobSha && next.commitSha === base.commitSha) {
      return { action: "keep" };
    }
    return { action: "advance", base: next };
  }
  if (!isBodyDirty(draft, base.body)) {
    return { action: "adopt", base: incoming };
  }
  return { action: "hold" };
}

/**
 * Which identity to take when the words match.
 *
 * A missing SHA is not news — the server component can render without one, and
 * treating that as "the blob has no SHA now" would drop the guard the next
 * save is made under, which is the whole thing we are protecting.
 */
function identityOf(
  incoming: NoteBase,
  base: NoteBase,
): Pick<NoteBase, "blobSha" | "commitSha"> {
  return {
    blobSha: incoming.blobSha ?? base.blobSha,
    commitSha: incoming.commitSha ?? base.commitSha,
  };
}
