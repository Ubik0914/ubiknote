import { describe, expect, it } from "vitest";

import {
  cellEnterAction,
  cellLines,
  cellList,
  cellSource,
  normalizeCellText,
  parseCellMarker,
} from "@/lib/markdown/table-cell";

describe("cellLines / cellSource", () => {
  it("splits on <br> in any of its spellings", () => {
    expect(cellLines("a<br>b")).toEqual(["a", "b"]);
    expect(cellLines("a<br/>b<BR />c")).toEqual(["a", "b", "c"]);
    expect(cellLines("no breaks")).toEqual(["no breaks"]);
  });

  it("round-trips", () => {
    expect(cellSource(cellLines("a<br/>b"))).toBe("a<br>b");
  });
});

describe("cellList", () => {
  it("reads a bullet list", () => {
    expect(cellList("- one<br>- two")).toEqual({
      ordered: false,
      items: ["one", "two"],
    });
    expect(cellList("* one<br>+ two")).toEqual({
      ordered: false,
      items: ["one", "two"],
    });
  });

  it("reads a numbered list", () => {
    expect(cellList("1. one<br>2. two")).toEqual({
      ordered: true,
      items: ["one", "two"],
    });
    expect(cellList("1) one<br>2) two")?.items).toEqual(["one", "two"]);
  });

  it("ignores blank lines between items", () => {
    expect(cellList("- one<br><br>- two")?.items).toEqual(["one", "two"]);
  });

  it("is not a list when only some lines carry a marker", () => {
    // Prose that happens to contain a dash is prose; making it a one-item list
    // would be a worse reading of what was written.
    expect(cellList("intro<br>- one")).toBeNull();
    expect(cellList("a - b")).toBeNull();
    expect(cellList("plain text")).toBeNull();
    expect(cellList("")).toBeNull();
  });

  it("takes its kind from the first item", () => {
    // Levels may differ — a numbered list under a bullet is ordinary enough —
    // so a mixed cell is still a list, named by where it starts.
    expect(cellList("- one<br>2. two")?.ordered).toBe(false);
    expect(cellList("1. one<br>- two")?.ordered).toBe(true);
  });
});

describe("parseCellMarker", () => {
  it("reads the marker and how far it is indented", () => {
    expect(parseCellMarker("- one")).toEqual({ indent: 0, ordered: false, rest: "one" });
    expect(parseCellMarker("  - under")).toEqual({
      indent: 2,
      ordered: false,
      rest: "under",
    });
    expect(parseCellMarker("1. one")).toEqual({ indent: 0, ordered: true, rest: "one" });
    expect(parseCellMarker("\t- tabbed")?.indent).toBe(2);
  });

  it("is null for a line without one", () => {
    expect(parseCellMarker("plain")).toBeNull();
    expect(parseCellMarker("-no space")).toBeNull();
    expect(parseCellMarker("a - b")).toBeNull();
  });
});

describe("normalizeCellText", () => {
  it("turns newlines into <br> so the row stays one line", () => {
    expect(normalizeCellText("- one\n- two")).toBe("- one<br>- two");
    expect(normalizeCellText("a\nb\nc")).toBe("a<br>b<br>c");
  });

  it("escapes bare pipes, keeping already-escaped ones", () => {
    expect(normalizeCellText("a | b")).toBe("a \\| b");
    expect(normalizeCellText("a \\| b")).toBe("a \\| b");
    expect(normalizeCellText("a|b\nc|d")).toBe("a\\|b<br>c\\|d");
  });

  it("keeps the indentation that nests one item under another", () => {
    // Trimming the leading side would flatten a sub-list on the next keystroke.
    expect(normalizeCellText("- top\n  - under")).toBe("- top<br>  - under");
    expect(normalizeCellText("- top\n  - under  ")).toBe("- top<br>  - under");
  });

  it("trims, and drops a trailing empty line", () => {
    // Pressing Shift+Enter and stopping should not leave a permanent blank row
    // inside the cell.
    expect(normalizeCellText("  padded  ")).toBe("padded");
    expect(normalizeCellText("a\n")).toBe("a");
    expect(normalizeCellText("a\n\nb")).toBe("a<br><br>b");
  });
});

describe("cellEnterAction", () => {
  it("leaves the cell on a keyboard, and breaks the line with Shift", () => {
    expect(cellEnterAction({ shiftKey: false, touch: false })).toBe("down");
    expect(cellEnterAction({ shiftKey: true, touch: false })).toBe("break");
  });

  it("breaks the line on a touch device, where there is no Shift to hold", () => {
    expect(cellEnterAction({ shiftKey: false, touch: true })).toBe("break");
    // An external keyboard on a tablet: Shift still means the same thing.
    expect(cellEnterAction({ shiftKey: true, touch: true })).toBe("break");
  });
});

import { cellHasCode, cellTokens, sourceOffsetForRendered } from "@/lib/markdown/table-cell";

describe("cellTokens", () => {
  it("splits a line into text and code spans", () => {
    expect(cellTokens("ht_reward_detail.`uni`")).toEqual([
      { kind: "text", text: "ht_reward_detail." },
      { kind: "code", fence: "`", text: "uni" },
    ]);
    expect(cellTokens("`plus_uni`・`plus_dynamic`")).toEqual([
      { kind: "code", fence: "`", text: "plus_uni" },
      { kind: "text", text: "・" },
      { kind: "code", fence: "`", text: "plus_dynamic" },
    ]);
  });

  it("matches the fence length and leaves an unclosed run as text", () => {
    expect(cellTokens("``a`b``")).toEqual([{ kind: "code", fence: "``", text: "a`b" }]);
    expect(cellTokens("a `b")).toEqual([{ kind: "text", text: "a `b" }]);
    expect(cellTokens("``")).toEqual([{ kind: "text", text: "``" }]);
  });

  it("knows whether a cell has any", () => {
    expect(cellHasCode("plain")).toBe(false);
    expect(cellHasCode("a<br>`b`")).toBe(true);
  });
});

describe("sourceOffsetForRendered", () => {
  // Drawn: "x.uni"   Text: "x.`uni`"
  it("carries a caret across the backticks", () => {
    expect(sourceOffsetForRendered("x.`uni`", 0)).toBe(0);
    expect(sourceOffsetForRendered("x.`uni`", 2)).toBe(2);
    expect(sourceOffsetForRendered("x.`uni`", 3)).toBe(4);
    expect(sourceOffsetForRendered("x.`uni`", 5)).toBe(7);
  });

  it("counts a line break as one on both sides", () => {
    // Drawn: "a\nb"   Text: "a\n`b`"
    expect(sourceOffsetForRendered("a\n`b`", 2)).toBe(3);
    expect(sourceOffsetForRendered("a\n`b`", 3)).toBe(5);
  });
});
