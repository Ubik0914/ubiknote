import { describe, expect, it } from "vitest";

import {
  MAX_NOTE_TABS,
  moveTabs,
  parseTabs,
  tabAfterClosing,
  tabBeside,
  visibleTabs,
  withTab,
  withTabAt,
} from "@/lib/workspace/note-tabs";

describe("parseTabs", () => {
  it("takes anything it cannot read as no tabs", () => {
    for (const raw of [null, "", "{", "{}", "7"]) expect(parseTabs(raw)).toEqual([]);
    expect(parseTabs('["a.md", 3, "", "a.md", "b.md"]')).toEqual(["a.md", "b.md"]);
  });
});

describe("withTab", () => {
  it("opens beside the note it was opened from, and only once", () => {
    expect(withTab(["a", "b"], "c", "a")).toEqual(["a", "c", "b"]);
    expect(withTab(["a", "b"], "c", null)).toEqual(["a", "b", "c"]);
    expect(withTab(["a", "b"], "a", "b")).toEqual(["a", "b"]);
  });

  it("drops the oldest past the limit, never the one being opened", () => {
    const full = Array.from({ length: MAX_NOTE_TABS }, (_, i) => `${i}`);
    const next = withTab(full, "new", "0");
    expect(next).toHaveLength(MAX_NOTE_TABS);
    expect(next[0]).toBe("new");
  });
});

describe("tabAfterClosing", () => {
  it("goes right, then left, then nowhere", () => {
    expect(tabAfterClosing(["a", "b", "c"], "b")).toBe("c");
    expect(tabAfterClosing(["a", "b"], "b")).toBe("a");
    expect(tabAfterClosing(["a"], "a")).toBeNull();
  });
});

describe("withTabAt", () => {
  it("puts a closed tab back in its place, or at the end of a shorter strip", () => {
    expect(withTabAt(["a", "c"], "b", 1)).toEqual(["a", "b", "c"]);
    expect(withTabAt(["a"], "d", 3)).toEqual(["a", "d"]);
    expect(withTabAt(["a", "b"], "a", 1)).toEqual(["a", "b"]);
  });
});

describe("tabBeside", () => {
  it("steps along and round the ends", () => {
    expect(tabBeside(["a", "b", "c"], "c", 1)).toBe("a");
    expect(tabBeside(["a", "b", "c"], "a", -1)).toBe("c");
    expect(tabBeside(["a", "b", "c"], "a", 1)).toBe("b");
  });

  it("starts from an end with no tab open, and stays put with one tab", () => {
    expect(tabBeside(["a", "b"], null, 1)).toBe("a");
    expect(tabBeside(["a", "b"], null, -1)).toBe("b");
    expect(tabBeside(["a"], "a", 1)).toBeNull();
    expect(tabBeside([], null, 1)).toBeNull();
  });
});

describe("moveTabs", () => {
  it("follows a renamed note and a moved folder, and ignores removals", () => {
    expect(
      moveTabs(["a.md", "x/b.md", "xy/c.md"], [
        { kind: "move", from: "a.md", to: "z.md" },
        { kind: "move", from: "x", to: "w/x" },
        { kind: "remove", path: "xy" },
      ]),
    ).toEqual(["z.md", "w/x/b.md", "xy/c.md"]);
  });
});

describe("visibleTabs", () => {
  it("hides a missing note, except the open one or when the list is not known", () => {
    expect(visibleTabs(["a", "b", "c"], new Set(["a"]), "c")).toEqual(["a", "c"]);
    expect(visibleTabs(["a", "b"], null, null)).toEqual(["a", "b"]);
  });
});
