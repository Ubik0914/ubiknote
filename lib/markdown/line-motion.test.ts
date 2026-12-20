import { EditorState } from "@codemirror/state";
import { EditorView, keymap } from "@codemirror/view";
import { describe, expect, it } from "vitest";

import { fenceWidgets } from "@/lib/markdown/fence-widgets";
import {
  appendsTrailingBlank,
  blockEntryLine,
  blockStepTarget,
  lineMotionKeymap,
  type BlockRange,
} from "@/lib/markdown/line-motion";

describe("blockEntryLine", () => {
  it("enters the line below when a forward move skipped a whole block", () => {
    // Caret on line 3, motion landed on line 8 → lines 4-7 were a collapsed
    // block, so line 4 is the one to enter.
    expect(blockEntryLine(3, 8, true)).toBe(4);
  });

  it("enters the line above when a backward move skipped a whole block", () => {
    expect(blockEntryLine(8, 3, false)).toBe(7);
  });

  it("returns null for an ordinary one-line move (nothing was skipped)", () => {
    expect(blockEntryLine(3, 4, true)).toBeNull();
    expect(blockEntryLine(4, 3, false)).toBeNull();
  });

  it("returns null when a wrapped line keeps the move on the same line", () => {
    // Vertical motion is by visual row, so a long wrapped line lands on the
    // same document line — that is not a skipped block.
    expect(blockEntryLine(3, 3, true)).toBeNull();
    expect(blockEntryLine(3, 3, false)).toBeNull();
  });

  it("treats a single-line block (an `---` rule) as an ordinary move", () => {
    // A one-line rule lands exactly one line away, so there is nothing to
    // "enter" — the caret is already going to land on it.
    expect(blockEntryLine(3, 4, true)).toBeNull();
  });
});

describe("blockStepTarget", () => {
  // A rendered block occupying offsets 6-20, with text on either side.
  const blocks: BlockRange[] = [{ from: 6, to: 20 }];
  const DOC_LENGTH = 30;

  it("jumps past a block the caret is sitting immediately before", () => {
    // Caret at 5 = end of the line above the block; landing on 21 = start of
    // the line below it, so the block stays rendered.
    expect(blockStepTarget(5, DOC_LENGTH, true, blocks)).toBe(21);
  });

  it("jumps past a block the caret is sitting immediately after", () => {
    expect(blockStepTarget(21, DOC_LENGTH, false, blocks)).toBe(5);
  });

  it("returns null when no block is adjacent, leaving default motion alone", () => {
    expect(blockStepTarget(2, DOC_LENGTH, true, blocks)).toBeNull();
    expect(blockStepTarget(25, DOC_LENGTH, false, blocks)).toBeNull();
  });

  it("does not jump backwards over a block that lies ahead of the caret", () => {
    expect(blockStepTarget(5, DOC_LENGTH, false, blocks)).toBeNull();
    expect(blockStepTarget(21, DOC_LENGTH, true, blocks)).toBeNull();
  });

  it("returns null when the block runs to the end of the document", () => {
    // Nothing past it to land on; the default's reveal-in-place is all there is.
    expect(blockStepTarget(5, 20, true, blocks)).toBeNull();
  });

  it("returns null when the block starts at the very beginning of the document", () => {
    expect(blockStepTarget(16, 30, false, [{ from: 0, to: 15 }])).toBeNull();
  });

  it("ignores blocks that merely overlap the caret instead of abutting it", () => {
    // `between()` hands us anything near the caret; only a block whose edge is
    // exactly one offset away is one we should step over.
    expect(blockStepTarget(10, DOC_LENGTH, true, blocks)).toBeNull();
  });
});

describe("lineMotionKeymap", () => {
  it("binds all four arrow keys", () => {
    const state = EditorState.create({
      doc: "a\nb",
      extensions: [lineMotionKeymap()],
    });
    const bound = state
      .facet(keymap)
      .flat()
      .map((b) => b.key);
    expect(bound.sort()).toEqual([
      "ArrowDown",
      "ArrowLeft",
      "ArrowRight",
      "ArrowUp",
    ]);
  });

  it("reads the same atomic ranges the fence widgets register", () => {
    // blockStepTarget is fed from EditorView.atomicRanges, so a rendered fence
    // has to show up there for ←/→ to be able to step over it.
    const doc = ["intro", "```js", "const a = 1;", "```", "tail"].join("\n");
    const state = EditorState.create({
      doc,
      selection: { anchor: 0 },
      extensions: [fenceWidgets(), lineMotionKeymap()],
    });
    const fakeView = { state } as unknown as EditorView;
    const ranges: BlockRange[] = [];
    for (const provider of state.facet(EditorView.atomicRanges)) {
      const cur = provider(fakeView).iter();
      while (cur.value) {
        ranges.push({ from: cur.from, to: cur.to });
        cur.next();
      }
    }
    expect(ranges).toHaveLength(1);
    const fence = ranges[0];
    expect(fence.from).toBe(doc.indexOf("```js"));
    expect(fence.to).toBe(doc.indexOf("\ntail"));

    // From the end of "intro", → should clear the whole fence and land on the
    // start of "tail" rather than opening the block.
    const beforeFence = doc.indexOf("\n```js");
    expect(blockStepTarget(beforeFence, doc.length, true, ranges)).toBe(
      doc.indexOf("tail"),
    );
    // And ← from the start of "tail" mirrors it.
    expect(blockStepTarget(doc.indexOf("tail"), doc.length, false, ranges)).toBe(
      beforeFence,
    );
  });
});

describe("appendsTrailingBlank", () => {
  it("adds a line when ↓ is pressed on a non-empty last line", () => {
    expect(appendsTrailingBlank(3, "last", 3, true)).toBe(true);
  });

  it("does nothing once the blank line is there", () => {
    // Self-limiting: one press adds the line, the next has nothing to add.
    expect(appendsTrailingBlank(3, "", 3, true)).toBe(false);
  });

  it("only applies at the end, and only going down", () => {
    expect(appendsTrailingBlank(2, "middle", 3, true)).toBe(false);
    expect(appendsTrailingBlank(3, "last", 3, false)).toBe(false);
  });
});
