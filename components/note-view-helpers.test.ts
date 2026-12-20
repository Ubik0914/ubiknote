import { describe, expect, it } from "vitest";

import {
  resolveConflict,
  saveTarget,
  shouldAutosave,
} from "@/components/note-view-helpers";

describe("shouldAutosave", () => {
  const base = { needsName: false, dirty: true, draftMode: false };

  it("autosaves a dirty, named, existing note", () => {
    expect(shouldAutosave(base)).toBe(true);
  });

  it("does not autosave a clean buffer or one still awaiting a name", () => {
    expect(shouldAutosave({ ...base, dirty: false })).toBe(false);
    expect(shouldAutosave({ ...base, needsName: true })).toBe(false);
  });

  it("never autosaves a draft — a note's first commit is an explicit save", () => {
    // Both kinds: the folder draft with no real path yet, and the
    // quick-capture draft that already has a timestamped one. Having somewhere
    // to write is not a reason to create the note on a timer.
    expect(shouldAutosave({ ...base, draftMode: true })).toBe(false);
  });

  it("autosaves once the note exists — the update case, not the create case", () => {
    expect(shouldAutosave({ ...base, draftMode: false })).toBe(true);
  });
});

describe("saveTarget", () => {
  const pathForName = (name: string) => `Inbox/${name}.md`;
  const base = {
    draftMode: true,
    inbox: true,
    titleDirty: false,
    titleDraft: "",
    draft: "",
    path: "Inbox/2026-08-27-153045.md",
    pathForName,
  };

  it("leaves an existing note (not a draft) untouched", () => {
    expect(saveTarget({ ...base, draftMode: false })).toEqual({
      path: "Inbox/2026-08-27-153045.md",
    });
  });

  it("leaves a non-inbox draft untouched — a folder draft is named through the prompt", () => {
    expect(saveTarget({ ...base, inbox: false })).toEqual({
      path: "Inbox/2026-08-27-153045.md",
    });
  });

  it("stays on the timestamped path while the body has no first line yet", () => {
    expect(saveTarget({ ...base, draft: "\n\n   \n" })).toEqual({
      path: "Inbox/2026-08-27-153045.md",
    });
  });

  it("derives the name from the body's first line for an untitled inbox draft", () => {
    expect(saveTarget({ ...base, draft: "Grocery list\n- eggs\n- milk" })).toEqual({
      path: "Inbox/Grocery list.md",
      derivedTitle: "Grocery list",
    });
  });

  it("honors a manually-typed title over the body's first line", () => {
    expect(
      saveTarget({
        ...base,
        titleDirty: true,
        titleDraft: "My own title",
        draft: "Something else entirely",
      }),
    ).toEqual({ path: "Inbox/My own title.md" });
  });
});

describe("resolveConflict", () => {
  it("saves through when the remote text is still what we started from", () => {
    expect(
      resolveConflict({
        remote: "Original body",
        base: "Original body",
        draft: "Original body, now edited",
      }),
    ).toBe("overwrite");
  });

  it("treats a remote that already holds our draft as settled", () => {
    expect(
      resolveConflict({
        remote: "Same text",
        base: "Older text",
        draft: "Same text",
      }),
    ).toBe("settled");
  });

  it("asks only when the remote text genuinely diverged", () => {
    expect(
      resolveConflict({
        remote: "Someone else's paragraph",
        base: "Original body",
        draft: "My paragraph",
      }),
    ).toBe("ask");
  });

  it("ignores line-ending differences, which are not edits", () => {
    expect(
      resolveConflict({
        remote: "line1\r\nline2\r\n",
        base: "line1\nline2\n",
        draft: "line1\nline2\nline3\n",
      }),
    ).toBe("overwrite");
  });

  it("settles rather than overwrites when remote, base and draft all agree", () => {
    expect(
      resolveConflict({ remote: "Body", base: "Body", draft: "Body" }),
    ).toBe("settled");
  });
});

describe("saveTarget — a name decided before the draft opened", () => {
  // Today's note. Its filename is the date, and deriving one from the body
  // would file it under the first sentence — findable tomorrow by nobody.
  const base = {
    draftMode: true,
    inbox: false,
    fixedName: true,
    titleDirty: false,
    titleDraft: "",
    draft: "a first line that would otherwise become the name\n",
    path: "日次/2026/2026-10-19.md",
    pathForName: (name: string) => `日次/2026/${name}.md`,
  };

  it("keeps the path it was given", () => {
    expect(saveTarget(base)).toEqual({ path: "日次/2026/2026-10-19.md" });
  });

  it("keeps it even when a title has been typed", () => {
    expect(saveTarget({ ...base, titleDirty: true, titleDraft: "Renamed" })).toEqual({
      path: "日次/2026/2026-10-19.md",
    });
  });

  it("leaves quick capture deriving its name as before", () => {
    expect(saveTarget({ ...base, fixedName: false, inbox: true })).toEqual({
      path: "日次/2026/a first line that would otherwise become the name.md",
      derivedTitle: "a first line that would otherwise become the name",
    });
  });
});

describe("shouldAutosave — turned off", () => {
  // The slider used to bottom out at a second, so "never autosave" was a
  // thing the settings could not say. 0 says it.
  const dirtyExistingNote = { needsName: false, dirty: true, draftMode: false };

  it("does not autosave at all when the interval is 0", () => {
    expect(shouldAutosave({ ...dirtyExistingNote, delayMs: 0 })).toBe(false);
  });

  it("still autosaves at any real interval", () => {
    expect(shouldAutosave({ ...dirtyExistingNote, delayMs: 1000 })).toBe(true);
    expect(shouldAutosave({ ...dirtyExistingNote, delayMs: 60_000 })).toBe(true);
  });

  it("is unchanged when no interval is given", () => {
    expect(shouldAutosave(dirtyExistingNote)).toBe(true);
  });
});
