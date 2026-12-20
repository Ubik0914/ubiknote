import { describe, expect, it } from "vitest";

import { reconcileBase, type NoteBase } from "@/lib/workspace/note-base";

const V0 = "# Note\n\nversion zero.\n";
const V1 = "# Note\n\nsomebody else wrote this.\n";

const base: NoteBase = { body: V0, blobSha: "sha0", commitSha: "c0" };

describe("reconcileBase", () => {
  it("holds its ground when the buffer has unsaved edits", () => {
    // The case that cost somebody their work: a refresh arrives carrying a
    // newer version while the buffer has edits. Adopting it would leave the
    // save guarded by the *new* SHA, which GitHub would happily accept.
    expect(
      reconcileBase({
        base,
        incoming: { body: V1, blobSha: "sha1", commitSha: "c1" },
        draft: V0 + "my edit\n",
      }),
    ).toEqual({ action: "hold" });
  });

  it("adopts when the buffer has nothing to lose", () => {
    // Nobody typed anything, so the newer version simply is the note now —
    // and the caller re-seeds the buffer, which is how a note left open in
    // read mode stops showing a version that no longer exists.
    expect(
      reconcileBase({
        base,
        incoming: { body: V1, blobSha: "sha1", commitSha: "c1" },
        draft: V0,
      }),
    ).toEqual({
      action: "adopt",
      base: { body: V1, blobSha: "sha1", commitSha: "c1" },
    });
  });

  it("takes the new identity when the words are the same", () => {
    // Our own save coming back around, or an amend: same text, new SHAs. The
    // guard has to move with them or the next save is made against a blob
    // that is no longer the branch's.
    expect(
      reconcileBase({
        base,
        incoming: { body: V0, blobSha: "sha0b", commitSha: "c0b" },
        draft: V0 + "still typing",
      }),
    ).toEqual({
      action: "advance",
      base: { body: V0, blobSha: "sha0b", commitSha: "c0b" },
    });
  });

  it("does not mistake a line-ending difference for somebody's edit", () => {
    // The editor loads CRLF as LF. That is a representation, not a change.
    expect(
      reconcileBase({
        base: { body: "a\r\nb\r\n", blobSha: "sha0" },
        incoming: { body: "a\nb\n", blobSha: "sha0" },
        draft: "a\nb\n",
      }),
    ).toEqual({ action: "keep" });
  });

  it("tells 'nothing happened' apart from 'somebody wrote and you cannot see it'", () => {
    // Both leave the base alone, so for a long time both were `keep`. They are
    // different news: the first is silence because there is nothing to say, the
    // second is silence in front of somebody else's writing the buffer cannot
    // show. Only the second is worth putting on screen, so only a decision
    // that distinguishes them can drive the refresh offer.
    const nothingMoved = reconcileBase({
      base,
      incoming: { ...base },
      draft: V0 + "my edit\n",
    });
    const remoteMoved = reconcileBase({
      base,
      incoming: { body: V1, blobSha: "sha1", commitSha: "c1" },
      draft: V0 + "my edit\n",
    });
    expect(nothingMoved.action).toBe("keep");
    expect(remoteMoved.action).toBe("hold");
  });

  it("does nothing at all when nothing moved", () => {
    expect(
      reconcileBase({ base, incoming: { ...base }, draft: V0 + "x" }),
    ).toEqual({ action: "keep" });
  });

  it("keeps the guard when the incoming version arrives without one", () => {
    // A render that produced no SHA is not the same as "this blob has no SHA";
    // dropping it would leave the next save unguarded.
    expect(
      reconcileBase({
        base,
        incoming: { body: V0 },
        draft: V0,
      }),
    ).toEqual({ action: "keep" });
  });

  it("adopts a version with no SHA rather than pretending it is ours", () => {
    expect(
      reconcileBase({ base, incoming: { body: V1 }, draft: V0 }),
    ).toEqual({ action: "adopt", base: { body: V1 } });
  });

  it("re-adopts after the buffer is reverted to its base", () => {
    // Discarding edits puts the buffer back on the base; the next refresh is
    // then free to bring the note forward.
    const withEdits = reconcileBase({
      base,
      incoming: { body: V1, blobSha: "sha1" },
      draft: "edited",
    });
    expect(withEdits).toEqual({ action: "hold" });
    expect(
      reconcileBase({ base, incoming: { body: V1, blobSha: "sha1" }, draft: V0 }),
    ).toEqual({ action: "adopt", base: { body: V1, blobSha: "sha1" } });
  });
});
