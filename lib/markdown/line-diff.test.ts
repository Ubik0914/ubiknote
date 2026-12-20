import { describe, expect, it } from "vitest";

import { applyHunk, hunksOf, diffLines, diffStats, MAX_CELLS } from "@/lib/markdown/line-diff";

describe("diffLines", () => {
  it("marks nothing when the texts are the same", () => {
    expect(diffLines("a\nb", "a\nb")).toEqual([
      { kind: "same", text: "a" },
      { kind: "same", text: "b" },
    ]);
  });

  it("finds a line added and a line removed, in reading order", () => {
    expect(diffLines("a\nb\nc", "a\nc\nd")).toEqual([
      { kind: "same", text: "a" },
      { kind: "remove", text: "b" },
      { kind: "same", text: "c" },
      { kind: "add", text: "d" },
    ]);
  });

  it("reads a changed line as one removed and one added", () => {
    const lines = diffLines("title\nold words\nend", "title\nnew words\nend")!;
    expect(lines.map((l) => l.kind)).toEqual(["same", "remove", "add", "same"]);
    expect(diffStats(lines)).toEqual({ added: 1, removed: 1 });
  });

  it("treats CRLF and LF as the same line ending", () => {
    expect(diffStats(diffLines("a\r\nb", "a\nb")!)).toEqual({ added: 0, removed: 0 });
  });

  it("goes from empty to something and back", () => {
    expect(diffStats(diffLines("", "x\ny")!)).toEqual({ added: 2, removed: 1 });
    expect(diffStats(diffLines("x\ny", "")!)).toEqual({ added: 1, removed: 2 });
  });

  it("declines notes too long to compare here", () => {
    const side = Math.ceil(Math.sqrt(MAX_CELLS)) + 10;
    const a = Array.from({ length: side }, (_, i) => `a${i}`).join("\n");
    const b = Array.from({ length: side }, (_, i) => `b${i}`).join("\n");
    expect(diffLines(a, b)).toBeNull();
  });
});

describe("hunks (#886)", () => {
  const now = ["# Note", "", "First paragraph, rewritten.", "", "Middle stays.", "", "Last, also rewritten."].join("\n");
  const old = ["# Note", "", "First paragraph.", "", "Middle stays.", "", "Last paragraph."].join("\n");

  it("finds one hunk per changed passage", () => {
    expect(hunksOf(diffLines(now, old)!)).toHaveLength(2);
  });

  it("puts back one passage and keeps the other as it is now", () => {
    const d = diffLines(now, old)!;
    const [first, last] = hunksOf(d);
    expect(applyHunk(d, first)).toBe(
      ["# Note", "", "First paragraph.", "", "Middle stays.", "", "Last, also rewritten."].join("\n"),
    );
    expect(applyHunk(d, last)).toBe(
      ["# Note", "", "First paragraph, rewritten.", "", "Middle stays.", "", "Last paragraph."].join("\n"),
    );
  });

  it("restores a deleted passage and removes an added one", () => {
    const d = diffLines("a\nnew\nb", "a\nb\ngone")!;
    const hs = hunksOf(d);
    expect(applyHunk(d, hs[0])).toBe("a\nb");
    expect(applyHunk(d, hs[1])).toBe("a\nnew\nb\ngone");
  });
});
