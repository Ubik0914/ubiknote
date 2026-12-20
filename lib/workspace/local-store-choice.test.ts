import { describe, expect, it } from "vitest";

import {
  currentFolder,
  otherFolders,
  recentFirst,
  resolveBackendChoice,
  type RememberedFolder,
} from "@/lib/workspace/local-store-choice";

describe("resolveBackendChoice", () => {
  it("reopens a linked folder whose permission survived", () => {
    expect(
      resolveBackendChoice({ name: "Notes", permission: "granted" }, "fs"),
    ).toEqual({
      kind: "fs",
      folderName: "Notes",
      pendingReconnectName: null,
      chosen: true,
    });
  });

  it("offers a folder that lost its grant, rather than resuming it", () => {
    // The browser only re-grants from a real click, so this can't be resolved
    // on load however much we would like it to — it becomes the picker's
    // first option instead.
    for (const permission of ["prompt", "denied"] as const) {
      expect(
        resolveBackendChoice({ name: "Notes", permission }, "fs"),
      ).toEqual({
        kind: "idb",
        folderName: null,
        pendingReconnectName: "Notes",
        chosen: false,
      });
    }
  });

  it("asks on a first visit", () => {
    expect(resolveBackendChoice(null, null)).toEqual({
      kind: "idb",
      folderName: null,
      pendingReconnectName: null,
      chosen: false,
    });
  });

  it("honours browser storage once it was chosen on purpose", () => {
    expect(resolveBackendChoice(null, "idb")).toEqual({
      kind: "idb",
      folderName: null,
      pendingReconnectName: null,
      chosen: true,
    });
  });

  it("does not fall back to browser storage when a chosen folder is gone", () => {
    // The choice was a folder, not "fs" in the abstract. With no handle left
    // there is nothing to honour, and quietly writing to browser storage
    // instead is the exact silent substitution this rule exists to prevent.
    expect(resolveBackendChoice(null, "fs")).toEqual({
      kind: "idb",
      folderName: null,
      pendingReconnectName: null,
      chosen: false,
    });
  });

  it("prefers a usable folder over a stored browser-storage choice", () => {
    // Connecting a folder rewrites the stored choice, so this pairing should
    // not arise — but if it does, the folder in hand is the better answer.
    expect(
      resolveBackendChoice({ name: "Notes", permission: "granted" }, "idb"),
    ).toEqual({
      kind: "fs",
      folderName: "Notes",
      pendingReconnectName: null,
      chosen: true,
    });
  });
});

// The folders this browser has opened before, which is what makes switching
// between two vaults a click rather than the OS picker every time.
const folders: RememberedFolder[] = [
  { id: "a", name: "Life", lastOpenedAt: 300 },
  { id: "b", name: "WORK", lastOpenedAt: 100 },
  { id: "c", name: "Scratch", lastOpenedAt: 200 },
];

describe("recentFirst", () => {
  it("offers the one used last, first", () => {
    expect(recentFirst(folders).map((f) => f.name)).toEqual(["Life", "Scratch", "WORK"]);
  });

  it("orders the same way twice when two share a timestamp", () => {
    const tied: RememberedFolder[] = [
      { id: "b", name: "WORK", lastOpenedAt: 100 },
      { id: "a", name: "Life", lastOpenedAt: 100 },
    ];
    expect(recentFirst(tied).map((f) => f.id)).toEqual(["a", "b"]);
    expect(recentFirst([...tied].reverse()).map((f) => f.id)).toEqual(["a", "b"]);
  });

  it("leaves the list it was given alone", () => {
    const before = folders.map((f) => f.id);
    recentFirst(folders);
    expect(folders.map((f) => f.id)).toEqual(before);
  });
});

describe("currentFolder", () => {
  it("reopens the one that was open", () => {
    expect(currentFolder(folders, "b")?.name).toBe("WORK");
  });

  it("opens nothing when the last one was forgotten", () => {
    // Not "the next most recent": being in a folder is something you ask for,
    // and the most recent of the rest is not that ask.
    expect(currentFolder(folders, "gone")).toBeNull();
  });

  it("opens nothing when there was no current one", () => {
    expect(currentFolder(folders, null)).toBeNull();
  });
});

describe("otherFolders", () => {
  it("leaves out the one already open", () => {
    expect(otherFolders(folders, "a").map((f) => f.name)).toEqual(["Scratch", "WORK"]);
  });

  it("offers all of them when none is open", () => {
    expect(otherFolders(folders, null).map((f) => f.name)).toEqual([
      "Life",
      "Scratch",
      "WORK",
    ]);
  });
});
