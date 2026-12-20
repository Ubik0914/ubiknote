import { describe, expect, it } from "vitest";

import {
  ARCHIVE_DIR,
  archivePathFor,
  isArchived,
  unarchivePathFor,
} from "@/lib/workspace/archive";

describe("isArchived", () => {
  it("matches the archive folder and its contents", () => {
    expect(isArchived(".archive")).toBe(true);
    expect(isArchived(".archive/note.md")).toBe(true);
    expect(isArchived(".archive/Work/deep/note.md")).toBe(true);
  });

  it("does not match unrelated paths", () => {
    expect(isArchived("note.md")).toBe(false);
    expect(isArchived("Work/note.md")).toBe(false);
  });

  it("does not match a folder that merely starts with the same letters", () => {
    expect(isArchived(".archived")).toBe(false);
    expect(isArchived(".archives/note.md")).toBe(false);
    // Nested, not top-level: only a root `.archive/` is the archive.
    expect(isArchived("Work/.archive/note.md")).toBe(false);
  });
});

describe("archivePathFor", () => {
  it("keeps the original sub-path under the archive folder", () => {
    expect(archivePathFor("note.md")).toBe(".archive/note.md");
    expect(archivePathFor("Work/notes/old.md")).toBe(".archive/Work/notes/old.md");
  });

  it("keeps notes of the same name from different folders apart", () => {
    // The reason the sub-path is preserved instead of flattened.
    expect(archivePathFor("a/old.md")).not.toBe(archivePathFor("b/old.md"));
  });

  it("archives folders as well as notes", () => {
    expect(archivePathFor("Work/notes")).toBe(".archive/Work/notes");
  });

  it("returns null for something already archived", () => {
    expect(archivePathFor(".archive/note.md")).toBeNull();
    expect(archivePathFor(ARCHIVE_DIR)).toBeNull();
  });
});

describe("unarchivePathFor", () => {
  it("restores the original location by stripping the prefix", () => {
    expect(unarchivePathFor(".archive/note.md")).toBe("note.md");
    expect(unarchivePathFor(".archive/Work/notes/old.md")).toBe("Work/notes/old.md");
  });

  it("round-trips with archivePathFor", () => {
    for (const p of ["note.md", "Work/notes/old.md", "a/b/c/d.md", "Work/notes"]) {
      expect(unarchivePathFor(archivePathFor(p)!)).toBe(p);
    }
  });

  it("returns null for paths that are not archived", () => {
    expect(unarchivePathFor("note.md")).toBeNull();
    expect(unarchivePathFor("Work/note.md")).toBeNull();
    expect(unarchivePathFor(".archived/note.md")).toBeNull();
  });

  it("returns null for the archive folder itself (no origin to return to)", () => {
    expect(unarchivePathFor(ARCHIVE_DIR)).toBeNull();
  });
});
