import { describe, expect, it } from "vitest";

import {
  blockAtLine,
  moveBlock,
  deleteBlock,
  deleteRange,
  duplicateBlock,
  duplicateRange,
  locateLines,
  transformRange,
  moveBlockByLine,
  renumberOrderedLists,
  transformBlock,
  topLevelBlocks,
} from "@/lib/markdown/blocks";

// Three single-line blocks A / B / C separated by blank lines. topLevelBlocks
// now gives each blank line its own block too, so this is a 5-block doc:
// A(1) blank(2) B(3) blank(4) C(5) — moveBlock/moveBlockByLine below operate
// on (or resolve to) the content blocks, A/B/C.
const ABC = ["A", "", "B", "", "C"].join("\n");

describe("moveBlock", () => {
  it("moves a block down (place after a later block)", () => {
    // Move A after C.
    const out = moveBlock(ABC, { start: 1, end: 1 }, { start: 5, end: 5 }, "after");
    expect(out).toBe(["B", "", "C", "", "A"].join("\n"));
  });

  it("moves a block up (place before an earlier block)", () => {
    // Move C before A.
    const out = moveBlock(ABC, { start: 5, end: 5 }, { start: 1, end: 1 }, "before");
    expect(out).toBe(["C", "", "A", "", "B"].join("\n"));
  });

  it("swaps neighbours (move B before A)", () => {
    const out = moveBlock(ABC, { start: 3, end: 3 }, { start: 1, end: 1 }, "before");
    expect(out).toBe(["B", "", "A", "", "C"].join("\n"));
  });

  it("keeps a multi-line block (with an internal blank) intact", () => {
    const doc = ["para", "", "```js", "a", "", "b", "```", "", "tail"].join("\n");
    // The fenced block spans lines 3-7; move it after "tail" (line 9).
    const out = moveBlock(doc, { start: 3, end: 7 }, { start: 9, end: 9 }, "after");
    expect(out).toBe(["para", "", "tail", "", "```js", "a", "", "b", "```"].join("\n"));
  });

  it("preserves leading frontmatter as an untouched prefix", () => {
    const doc = ["---", "t: x", "---", "", "A", "", "B"].join("\n");
    // Move B (line 7) before A (line 5).
    const out = moveBlock(doc, { start: 7, end: 7 }, { start: 5, end: 5 }, "before");
    expect(out).toBe(["---", "t: x", "---", "", "B", "", "A"].join("\n"));
  });

  it("moves a rule, leaving exactly one separator behind", () => {
    const doc = ["A", "", "---", "", "B"].join("\n");
    // The rule is a single-line block (line 3); move it after B.
    const out = moveBlock(doc, { start: 3, end: 3 }, { start: 5, end: 5 }, "after");
    expect(out).toBe(["A", "", "B", "", "---"].join("\n"));
  });

  it("does not double up blanks when a rule lands between blocks", () => {
    const doc = ["A", "", "---", "", "B", "", "C"].join("\n");
    const out = moveBlock(doc, { start: 3, end: 3 }, { start: 5, end: 5 }, "after");
    expect(out).toBe(["A", "", "B", "", "---", "", "C"].join("\n"));
  });

  it("moves a rule to the top without a stray leading blank", () => {
    const doc = ["A", "", "---", "", "B"].join("\n");
    const out = moveBlock(doc, { start: 3, end: 3 }, { start: 1, end: 1 }, "before");
    expect(out).toBe(["---", "", "A", "", "B"].join("\n"));
  });

  it("keeps a moved block separated when it passes a rule block", () => {
    const doc = ["A", "", "---", "", "B"].join("\n");
    // Move A (1) after the rule (3).
    const out = moveBlock(doc, { start: 1, end: 1 }, { start: 3, end: 3 }, "after");
    expect(out).toBe(["---", "", "A", "", "B"].join("\n"));
  });

  it("keeps a rule blank-separated even when dropped into a tight paragraph", () => {
    // B and C are a tight (line-adjacent) paragraph; without the isRule guard
    // this used to glue the rule directly onto both — corrupting B into a
    // setext heading. Regression test for that bug.
    const doc = ["A", "", "---", "", "B", "C"].join("\n");
    const out = moveBlock(doc, { start: 3, end: 3 }, { start: 5, end: 5 }, "after");
    expect(out).toBe(["A", "", "B", "", "---", "", "C"].join("\n"));
  });

  it("rejects invalid or overlapping ranges", () => {
    expect(moveBlock(ABC, { start: 1, end: 1 }, { start: 1, end: 1 }, "before")).toBeNull();
    expect(moveBlock(ABC, { start: 1, end: 3 }, { start: 3, end: 5 }, "after")).toBeNull();
    expect(moveBlock(ABC, { start: 0, end: 1 }, { start: 3, end: 3 }, "after")).toBeNull();
    expect(moveBlock(ABC, { start: 1, end: 1 }, { start: 9, end: 9 }, "after")).toBeNull();
  });
});

describe("topLevelBlocks", () => {
  it("gives each line its own block, including a blank line between them", () => {
    expect(topLevelBlocks(ABC)).toEqual([
      { start: 1, end: 1 },
      { start: 2, end: 2 }, // the blank line is its own block too
      { start: 3, end: 3 },
      { start: 4, end: 4 },
      { start: 5, end: 5 },
    ]);
  });

  it("fans out a run of several consecutive blank lines to one block per line", () => {
    const doc = ["A", "", "", "", "B"].join("\n");
    expect(topLevelBlocks(doc)).toEqual([
      { start: 1, end: 1 },
      { start: 2, end: 2 }, // each blank line is its own block
      { start: 3, end: 3 },
      { start: 4, end: 4 },
      { start: 5, end: 5 },
    ]);
  });

  it("keeps a fenced code block whole (internal blanks don't split it)", () => {
    const doc = ["p", "", "```js", "a", "", "b", "```", "", "tail"].join("\n");
    expect(topLevelBlocks(doc)).toEqual([
      { start: 1, end: 1 },
      { start: 2, end: 2 },
      { start: 3, end: 7 }, // the fence, including its internal blank line
      { start: 8, end: 8 },
      { start: 9, end: 9 },
    ]);
  });

  it("splits a list into one block per item, same as a paragraph's lines", () => {
    const doc = ["- a", "- b", "", "para"].join("\n");
    expect(topLevelBlocks(doc)).toEqual([
      { start: 1, end: 1 },
      { start: 2, end: 2 },
      { start: 3, end: 3 },
      { start: 4, end: 4 },
    ]);
  });

  it("splits an ordered/loose list the same way, with blanks as their own blocks", () => {
    const doc = ["1. a", "", "2. b", "", "3. c"].join("\n");
    expect(topLevelBlocks(doc)).toEqual([
      { start: 1, end: 1 },
      { start: 2, end: 2 },
      { start: 3, end: 3 },
      { start: 4, end: 4 },
      { start: 5, end: 5 },
    ]);
  });

  it("keeps a list item's wrapped continuation line grouped with it", () => {
    // Line 2 has no list marker, so the run isn't "all list marker" — it stays
    // whole rather than being split, the same way a mixed run always has.
    const doc = ["- a", "  continued", "", "- b"].join("\n");
    expect(topLevelBlocks(doc)).toEqual([
      { start: 1, end: 2 },
      { start: 3, end: 3 },
      { start: 4, end: 4 },
    ]);
  });

  it("splits a plain-text paragraph into one block per line", () => {
    const doc = ["line one", "line two", "line three"].join("\n");
    expect(topLevelBlocks(doc)).toEqual([
      { start: 1, end: 1 },
      { start: 2, end: 2 },
      { start: 3, end: 3 },
    ]);
  });

  it("keeps a run containing a marker line whole (a table stays grouped)", () => {
    // The `|` table row makes the run non-plain, so it is not split per line.
    expect(topLevelBlocks(["| a | b |", "| - | - |", "| 1 | 2 |"].join("\n"))).toEqual([
      { start: 1, end: 3 },
    ]);
  });

  it("leaves a heading on its own, whatever follows it without a blank line", () => {
    // A heading is one line by definition. Letting the next line join it put
    // the heading and the thing under it — a code fence, a table, a paragraph
    // — in one block, with one handle and one highlight over both.
    expect(topLevelBlocks(["## Title", "```js", "a", "```"].join("\n"))).toEqual([
      { start: 1, end: 1 },
      { start: 2, end: 4 },
    ]);
    expect(topLevelBlocks(["## Title", "some prose"].join("\n"))).toEqual([
      { start: 1, end: 1 },
      { start: 2, end: 2 },
    ]);
    expect(topLevelBlocks(["## One", "### Two"].join("\n"))).toEqual([
      { start: 1, end: 1 },
      { start: 2, end: 2 },
    ]);
    expect(topLevelBlocks(["## Title", "| a | b |", "| - | - |"].join("\n"))).toEqual([
      { start: 1, end: 1 },
      { start: 2, end: 3 },
    ]);
  });

  it("leaves a fence on its own, with no blank line around it", () => {
    // The fence is a delimited region: the line before it is not part of it,
    // and neither is the line after its closing marker.
    expect(topLevelBlocks(["prose", "```js", "a", "```", "tail"].join("\n"))).toEqual([
      { start: 1, end: 1 },
      { start: 2, end: 4 },
      { start: 5, end: 5 },
    ]);
  });

  it("skips leading frontmatter", () => {
    const doc = ["---", "t: x", "---", "", "body"].join("\n");
    expect(topLevelBlocks(doc)).toEqual([
      { start: 4, end: 4 }, // the blank line right after frontmatter
      { start: 5, end: 5 },
    ]);
  });

  it("gives a blank-separated thematic break its own single-line block", () => {
    const doc = ["A", "", "---", "", "B"].join("\n");
    expect(topLevelBlocks(doc)).toEqual([
      { start: 1, end: 1 },
      { start: 2, end: 2 },
      { start: 3, end: 3 },
      { start: 4, end: 4 },
      { start: 5, end: 5 },
    ]);
  });

  it("keeps a rule glued to text as one block (setext heading, not a rule)", () => {
    const doc = ["A", "---", "", "B"].join("\n");
    expect(topLevelBlocks(doc)).toEqual([
      { start: 1, end: 2 }, // "A" + "---" stay glued — not blank-separated
      { start: 3, end: 3 },
      { start: 4, end: 4 },
    ]);
  });

  it("does not pull a rule into frontmatter", () => {
    const doc = ["---", "t: x", "---", "", "---", "", "B"].join("\n");
    expect(topLevelBlocks(doc)).toEqual([
      { start: 4, end: 4 },
      { start: 5, end: 5 },
      { start: 6, end: 6 },
      { start: 7, end: 7 },
    ]);
  });
});

describe("blockAtLine", () => {
  it("finds the block containing a line, including a blank-line block", () => {
    const doc = ["- a", "- b", "", "para"].join("\n");
    expect(blockAtLine(doc, 1)).toEqual({ start: 1, end: 1 });
    expect(blockAtLine(doc, 2)).toEqual({ start: 2, end: 2 });
    expect(blockAtLine(doc, 4)).toEqual({ start: 4, end: 4 });
    expect(blockAtLine(doc, 3)).toEqual({ start: 3, end: 3 }); // the blank line
  });
});

describe("moveBlockByLine", () => {
  it("moves a block up, skipping the blank block, and reports the caret line", () => {
    // ABC: A(1) blank(2) B(3) blank(4) C(5). Move B up → B A C, caret on line 1.
    expect(moveBlockByLine(ABC, 3, "up")).toEqual({
      text: ["B", "", "A", "", "C"].join("\n"),
      cursorLine: 1,
    });
  });

  it("moves a block down, skipping the blank block, and reports the caret line", () => {
    // Move B down → A C B, caret on line 5.
    expect(moveBlockByLine(ABC, 3, "down")).toEqual({
      text: ["A", "", "C", "", "B"].join("\n"),
      cursorLine: 5,
    });
  });

  it("returns null at the ends (only blank blocks beyond the edge content block)", () => {
    expect(moveBlockByLine(ABC, 1, "up")).toBeNull();
    expect(moveBlockByLine(ABC, 5, "down")).toBeNull();
  });

  it("moves a blank block itself, same as any other block", () => {
    // Move the blank line (2) up, ahead of A. moveBlock's seam logic treats
    // a blank-only block as carrying its own separator (like a rule), so a
    // fresh one is added at the new seam too — content isn't lost, but A and
    // B end up with a blank between them as well as before A.
    expect(moveBlockByLine(ABC, 2, "up")).toEqual({
      text: ["", "A", "", "B", "", "C"].join("\n"),
      cursorLine: 1,
    });
  });

  it("keeps the caret's line offset within a multi-line block", () => {
    // A paragraph and a fenced block (fences stay whole); move the fence up
    // with the caret on its 2nd line.
    const doc = ["p", "", "```", "b1", "b2", "```"].join("\n");
    const res = moveBlockByLine(doc, 4, "up");
    expect(res?.text).toBe(["```", "b1", "b2", "```", "", "p"].join("\n"));
    expect(res?.cursorLine).toBe(2); // b1 is now line 2 (caret was on line 4, offset 1)
  });
});

describe("duplicateBlock / deleteBlock", () => {
  it("duplicates a block, caret on the copy", () => {
    expect(duplicateBlock(ABC, 3)).toEqual({
      text: ["A", "", "B", "", "B", "", "C"].join("\n"),
      cursorLine: 5,
    });
  });

  it("deletes a block and one separator", () => {
    expect(deleteBlock(ABC, 3)).toEqual({
      text: ["A", "", "C"].join("\n"),
      cursorLine: 3,
    });
  });

  it("deletes a blank-line block, joining its neighbours", () => {
    // Deleting the blank block itself needs no extra separator logic — its
    // neighbours (A and B) simply end up adjacent.
    expect(deleteBlock(ABC, 2)).toEqual({
      text: ["A", "B", "", "C"].join("\n"),
      cursorLine: 2,
    });
  });

  it("duplicates a blank-line block, widening the gap", () => {
    expect(duplicateBlock(ABC, 2)).toEqual({
      text: ["A", "", "", "B", "", "C"].join("\n"),
      cursorLine: 3,
    });
  });

  it("deletes a rule, leaving exactly one blank between its former neighbours", () => {
    // Regression test: with the rule's range including both surrounding
    // blanks (the old blocks.ts model), deleting it used to remove both and
    // leave "A\nB" with zero separation, merging the two into one paragraph.
    expect(deleteBlock(["A", "", "---", "", "B"].join("\n"), 3)).toEqual({
      text: ["A", "", "B"].join("\n"),
      cursorLine: 3,
    });
  });

  it("duplicates a rule with exactly one blank between the two copies", () => {
    // Regression test: the old model left a stray double blank here.
    expect(duplicateBlock(["A", "", "---", "", "B"].join("\n"), 3)).toEqual({
      text: ["A", "", "---", "", "---", "", "B"].join("\n"),
      cursorLine: 5,
    });
  });
});

describe("tight paragraph (per-line) blocks", () => {
  const PARA = ["a", "b", "c"].join("\n");

  it("reorders a line within a paragraph without inserting blanks (move up)", () => {
    // Move b before a: lines stay tight, no blank separation.
    const out = moveBlock(PARA, { start: 2, end: 2 }, { start: 1, end: 1 }, "before");
    expect(out).toBe(["b", "a", "c"].join("\n"));
  });

  it("reorders a line within a paragraph without inserting blanks (move down)", () => {
    // Move a after b.
    const out = moveBlock(PARA, { start: 1, end: 1 }, { start: 2, end: 2 }, "after");
    expect(out).toBe(["b", "a", "c"].join("\n"));
  });

  it("moveBlockByLine keeps paragraph lines tight and tracks the caret", () => {
    expect(moveBlockByLine(PARA, 2, "up")).toEqual({
      text: ["b", "a", "c"].join("\n"),
      cursorLine: 1,
    });
    expect(moveBlockByLine(PARA, 2, "down")).toEqual({
      text: ["a", "c", "b"].join("\n"),
      cursorLine: 3,
    });
  });

  it("deletes a paragraph line, leaving the rest tight", () => {
    expect(deleteBlock(PARA, 2)).toEqual({
      text: ["a", "c"].join("\n"),
      cursorLine: 2,
    });
  });

  it("duplicates a paragraph line as an adjacent line", () => {
    expect(duplicateBlock(PARA, 2)).toEqual({
      text: ["a", "b", "b", "c"].join("\n"),
      cursorLine: 3,
    });
  });

  it("pulls a line out to another block, healing the source paragraph", () => {
    // Move b (line 2 of the paragraph) after the blank-separated block D.
    const doc = ["a", "b", "c", "", "D"].join("\n");
    const out = moveBlock(doc, { start: 2, end: 2 }, { start: 5, end: 5 }, "after");
    expect(out).toBe(["a", "c", "", "D", "", "b"].join("\n"));
  });
});

describe("tight list (per-line) blocks", () => {
  const LIST = ["- a", "- b", "- c"].join("\n");

  it("reorders a list item without inserting blanks", () => {
    const out = moveBlock(LIST, { start: 2, end: 2 }, { start: 1, end: 1 }, "before");
    expect(out).toBe(["- b", "- a", "- c"].join("\n"));
  });

  it("moveBlockByLine moves one list item past its neighbour", () => {
    expect(moveBlockByLine(LIST, 2, "up")).toEqual({
      text: ["- b", "- a", "- c"].join("\n"),
      cursorLine: 1,
    });
  });

  it("duplicates one list item as an adjacent line", () => {
    expect(duplicateBlock(LIST, 2)).toEqual({
      text: ["- a", "- b", "- b", "- c"].join("\n"),
      cursorLine: 3,
    });
  });

  it("deletes one list item, leaving the rest of the list tight", () => {
    expect(deleteBlock(LIST, 2)).toEqual({
      text: ["- a", "- c"].join("\n"),
      cursorLine: 2,
    });
  });
});

describe("renumberOrderedLists", () => {
  it("resequences a tight ordered list", () => {
    expect(renumberOrderedLists(["2. b", "1. a", "3. c"].join("\n"))).toBe(
      ["1. b", "2. a", "3. c"].join("\n"),
    );
  });

  it("restarts each list at 1, normalizing arbitrary source numbers", () => {
    expect(renumberOrderedLists(["3. a", "9. b", "1. c"].join("\n"))).toBe(
      ["1. a", "2. b", "3. c"].join("\n"),
    );
  });

  it("continues a loose (blank-separated) list as one list", () => {
    expect(renumberOrderedLists(["1. a", "", "5. b", "", "2. c"].join("\n"))).toBe(
      ["1. a", "", "2. b", "", "3. c"].join("\n"),
    );
  });

  it("restarts numbering after a non-list block breaks the run", () => {
    const doc = ["1. a", "2. b", "", "para", "", "1. x", "9. y"].join("\n");
    expect(renumberOrderedLists(doc)).toBe(
      ["1. a", "2. b", "", "para", "", "1. x", "2. y"].join("\n"),
    );
  });

  it("keeps the `)` marker style and leaves bullets alone", () => {
    expect(renumberOrderedLists(["3) a", "1) b"].join("\n"))).toBe(
      ["1) a", "2) b"].join("\n"),
    );
    expect(renumberOrderedLists(["- a", "- b"].join("\n"))).toBe(
      ["- a", "- b"].join("\n"),
    );
  });

  it("does not renumber inside a fenced code block", () => {
    const doc = ["1. a", "", "```", "3. not a list", "1. still not", "```", "", "5. b"].join(
      "\n",
    );
    expect(renumberOrderedLists(doc)).toBe(
      ["1. a", "", "```", "3. not a list", "1. still not", "```", "", "2. b"].join("\n"),
    );
  });

  it("leaves nested/indented ordered items to their own numbering", () => {
    const doc = ["1. a", "   1. nested", "   5. nested two", "2. b"].join("\n");
    expect(renumberOrderedLists(doc)).toBe(doc);
  });
});

describe("ordered-list reorder renumbers", () => {
  it("moveBlock resequences after a drag", () => {
    const doc = ["1. a", "2. b", "3. c"].join("\n");
    // Drag the third item above the first.
    const out = moveBlock(doc, { start: 3, end: 3 }, { start: 1, end: 1 }, "before");
    expect(out).toBe(["1. c", "2. a", "3. b"].join("\n"));
  });

  it("moveBlockByLine resequences a keyboard move", () => {
    const doc = ["1. a", "2. b", "3. c"].join("\n");
    expect(moveBlockByLine(doc, 1, "down")).toEqual({
      text: ["1. b", "2. a", "3. c"].join("\n"),
      cursorLine: 2,
    });
  });

  it("deleteBlock resequences the remaining items", () => {
    const doc = ["1. a", "2. b", "3. c"].join("\n");
    expect(deleteBlock(doc, 2)).toEqual({
      text: ["1. a", "2. c"].join("\n"),
      cursorLine: 2,
    });
  });

  it("duplicateBlock resequences the copy into the list", () => {
    const doc = ["1. a", "2. b"].join("\n");
    expect(duplicateBlock(doc, 1)).toEqual({
      text: ["1. a", "2. a", "3. b"].join("\n"),
      cursorLine: 2,
    });
  });
});

describe("transformBlock", () => {
  it("turns a paragraph into a heading and back", () => {
    expect(transformBlock("hello", 1, "h2")).toBe("## hello");
    expect(transformBlock("## hello", 1, "text")).toBe("hello");
  });

  it("converts only the one list item at the given line (lists are per-line blocks)", () => {
    expect(transformBlock("- a\n- b", 1, "ordered")).toBe("1. a\n- b");
    expect(transformBlock("- a\n- b", 2, "ordered")).toBe("- a\n1. b");
    expect(transformBlock("- a\n- b", 1, "quote")).toBe("> a\n- b");
    // Turning item 1 into a todo leaves "2. b" as the lone ordered item, which
    // renumbering normalizes back to "1. b".
    expect(transformBlock("1. a\n2. b", 1, "todo")).toBe("- [ ] a\n1. b");
  });
});

describe("ranges of blocks (#883)", () => {
  const doc = ["A", "", "B", "", "C", "", "D"].join("\n");

  it("deletes a range with one separator", () => {
    expect(deleteRange(doc, { start: 3, end: 5 })?.text).toBe(["A", "", "D"].join("\n"));
  });

  it("duplicates a range after itself", () => {
    const r = duplicateRange(doc, { start: 1, end: 3 })!;
    expect(r.text).toBe(["A", "", "B", "", "A", "", "B", "", "C", "", "D"].join("\n"));
    expect(r.copy).toEqual({ start: 5, end: 7 });
  });

  it("turns every block of a range into a list, leaving blank lines", () => {
    expect(transformRange(doc, { start: 1, end: 3 }, "bullet")).toBe(["- A", "", "- B", "", "C", "", "D"].join("\n"));
  });

  it("finds moved lines nearest where they were put", () => {
    const moved = moveBlock(doc, { start: 1, end: 3 }, { start: 7, end: 7 }, "after")!;
    expect(moved).toBe(["C", "", "D", "", "A", "", "B"].join("\n"));
    expect(locateLines(moved, ["A", "", "B"], 8)).toEqual({ start: 5, end: 7 });
  });
});
