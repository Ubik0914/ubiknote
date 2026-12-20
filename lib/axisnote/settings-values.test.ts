import { describe, expect, it } from "vitest";
import { parseSettings } from "@/lib/axisnote/config";
describe("settings.json round-trip", () => {
  it("keeps a language choice", () => {
    expect(parseSettings(JSON.stringify({ language: "ja" })).language).toBe("ja");
    expect(parseSettings(JSON.stringify({ language: "en" })).language).toBe("en");
  });
  it("falls back to auto for junk or absence", () => {
    expect(parseSettings(JSON.stringify({ language: "de" })).language).toBe("auto");
    expect(parseSettings("{}").language).toBe("auto");
  });
});

describe("folder icon round-trip", () => {
  it("keeps a choice", () => {
    expect(parseSettings(JSON.stringify({ folderIcon: "chevron" })).folderIcon).toBe(
      "chevron",
    );
    expect(parseSettings(JSON.stringify({ folderIcon: "folder" })).folderIcon).toBe(
      "folder",
    );
  });
  it("falls back to the folder glyph for junk or absence", () => {
    expect(parseSettings(JSON.stringify({ folderIcon: "triangle" })).folderIcon).toBe(
      "folder",
    );
    expect(parseSettings("{}").folderIcon).toBe("folder");
  });
});

describe("untitled-name round-trip", () => {
  it("keeps a choice", () => {
    expect(parseSettings(JSON.stringify({ untitledName: "date" })).untitledName).toBe(
      "date",
    );
    expect(
      parseSettings(JSON.stringify({ untitledName: "first-line" })).untitledName,
    ).toBe("first-line");
  });
  it("falls back to the first line for junk or absence", () => {
    expect(parseSettings(JSON.stringify({ untitledName: "uuid" })).untitledName).toBe(
      "first-line",
    );
    expect(parseSettings("{}").untitledName).toBe("first-line");
  });
});

describe("save-folder round-trip", () => {
  it("keeps folders that are safe to write to", () => {
    const s = parseSettings(
      JSON.stringify({
        noteFolder: "Notes",
        importFolder: "Clippings/2026",
        archiveFolder: "Archive",
        captureFolder: "Daily",
      }),
    );
    expect([s.noteFolder, s.importFolder, s.archiveFolder, s.captureFolder]).toEqual([
      "Notes",
      "Clippings/2026",
      "Archive",
      "Daily",
    ]);
  });

  it("defaults to the behaviour that predates the setting", () => {
    const s = parseSettings("{}");
    expect(s.noteFolder).toBe("");
    expect(s.importFolder).toBe("");
    expect(s.archiveFolder).toBe(".archive");
    expect(s.captureFolder).toBe("Inbox");
  });

  it("refuses traversal and protected dot-directories", () => {
    const s = parseSettings(
      JSON.stringify({
        noteFolder: "../../etc",
        importFolder: ".github",
        archiveFolder: ".ssh",
        captureFolder: 12,
      }),
    );
    expect(s.noteFolder).toBe("");
    expect(s.importFolder).toBe("");
    // Archiving has to land somewhere writable, so a refused value returns the
    // one folder the write policy carves out.
    expect(s.archiveFolder).toBe(".archive");
    expect(s.captureFolder).toBe("Inbox");
  });

  it("never leaves the archive folder empty", () => {
    expect(parseSettings(JSON.stringify({ archiveFolder: "" })).archiveFolder).toBe(
      ".archive",
    );
  });
});
