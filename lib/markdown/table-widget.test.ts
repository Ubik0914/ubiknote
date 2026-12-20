import { EditorState } from "@codemirror/state";
import { describe, expect, it } from "vitest";

import { buildDecorations, tableWidgets } from "@/lib/markdown/table-widget";

// Collect the decoration ranges the builder produces for a given doc and
// cursor position, split into table widgets (replace decorations) and the
// nowrap line marks applied to revealed source rows. Exercises the real
// CodeMirror RangeSet path in Node (no DOM; the widget's toDOM is never
// called).
function decorations(doc: string, cursor: number) {
  const state = EditorState.create({
    doc,
    selection: { anchor: cursor },
  });
  const set = buildDecorations(state);
  const widgets: { from: number; to: number }[] = [];
  const srcLines: number[] = [];
  const cur = set.iter();
  while (cur.value) {
    if (cur.from === cur.to) srcLines.push(cur.from);
    else widgets.push({ from: cur.from, to: cur.to });
    cur.next();
  }
  return { widgets, srcLines };
}

function widgetRanges(doc: string, cursor: number): { from: number; to: number }[] {
  return decorations(doc, cursor).widgets;
}

const DOC = ["intro", "", "| a | b |", "| - | - |", "| 1 | 2 |", "", "tail"].join("\n");

describe("table widget decorations", () => {
  it("wraps a table block when the caret is outside it", () => {
    // Caret in "intro" (offset 0) — the table should be widgetised.
    const ranges = widgetRanges(DOC, 0);
    expect(ranges).toHaveLength(1);
    // Block spans the header line start through the last body line end.
    const lines = DOC.split("\n");
    const headerStart = lines.slice(0, 2).join("\n").length + 1; // after "intro\n\n"
    expect(ranges[0].from).toBe(headerStart);
  });

  it("drops the widget and marks the source rows nowrap when the caret is inside", () => {
    const headerStart = ["intro", "", ""].join("\n").length; // start of "| a | b |"
    // Put the caret in the middle of the table (a body cell).
    const bodyPos = DOC.indexOf("| 1 | 2 |") + 3;
    expect(bodyPos).toBeGreaterThan(headerStart);
    const { widgets, srcLines } = decorations(DOC, bodyPos);
    expect(widgets).toHaveLength(0);
    // One cm-table-src line mark per table row (header, delimiter, body), each
    // anchored at its line start.
    expect(srcLines).toEqual([
      DOC.indexOf("| a | b |"),
      DOC.indexOf("| - | - |"),
      DOC.indexOf("| 1 | 2 |"),
    ]);
  });

  it("produces no widgets for a doc without tables", () => {
    expect(widgetRanges(["a", "", "b"].join("\n"), 0)).toHaveLength(0);
  });

  it("registers as a state field (block widgets need state, not a plugin)", () => {
    // Would throw if provided via a ViewPlugin; a StateField is accepted.
    const state = EditorState.create({ doc: DOC, extensions: [tableWidgets()] });
    expect(state.doc.lines).toBe(7);
  });
});
