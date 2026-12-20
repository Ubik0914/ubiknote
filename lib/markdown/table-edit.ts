// CodeMirror glue for Obsidian-style pipe-table editing. Tab / Shift+Tab move
// between cells, Enter drops into the cell below (adding a row past the last
// one), and every move re-aligns the whole table's pipes. All the parsing and
// formatting lives in `table.ts`; this file just maps the editor state onto it.

import { EditorSelection, type Extension } from "@codemirror/state";
import { EditorView, keymap } from "@codemirror/view";
import { completionStatus } from "@codemirror/autocomplete";

import {
  columnAt,
  formatTable,
  isDelimiterRow,
  navigate,
  parseTable,
  type NavKind,
} from "@/lib/markdown/table";

function tableCommand(kind: NavKind) {
  return (view: EditorView): boolean => {
    const { state } = view;
    if (state.readOnly) return false;
    // Let an open completion popup own Tab/Enter.
    if (completionStatus(state) === "active") return false;
    if (state.selection.ranges.length !== 1) return false;
    const sel = state.selection.main;
    if (!sel.empty) return false;

    const headLine = state.doc.lineAt(sel.head);
    if (!headLine.text.includes("|")) return false;

    // Grow a contiguous block of non-blank pipe lines around the cursor.
    let startNo = headLine.number;
    let endNo = headLine.number;
    while (startNo > 1) {
      const t = state.doc.line(startNo - 1).text;
      if (t.includes("|") && t.trim() !== "") startNo--;
      else break;
    }
    const lastLine = state.doc.lines;
    while (endNo < lastLine) {
      const t = state.doc.line(endNo + 1).text;
      if (t.includes("|") && t.trim() !== "") endNo++;
      else break;
    }
    // A real table needs a header + a delimiter row as its second line.
    if (endNo - startNo < 1) return false;
    if (!isDelimiterRow(state.doc.line(startNo + 1).text)) return false;

    const blockLines: string[] = [];
    for (let n = startNo; n <= endNo; n++) blockLines.push(state.doc.line(n).text);
    const table = parseTable(blockLines);

    const delimNo = startNo + 1;
    const totalNav = 1 + table.body.length;
    let navRow = headLine.number <= delimNo ? 0 : headLine.number - delimNo;
    if (navRow > totalNav - 1) navRow = totalNav - 1;
    let col = columnAt(headLine.text, sel.head - headLine.from);
    if (col > table.colCount - 1) col = table.colCount - 1;

    const target = navigate(table, navRow, col, kind);
    const fmt = formatTable(table);
    const newText = fmt.lines.join("\n");
    const from = state.doc.line(startNo).from;
    const to = state.doc.line(endNo).to;

    // Locate the destination cell's text within the reformatted block. The
    // delimiter sits at output line 1, so body rows are offset by one.
    const outLineIndex = target.row === 0 ? 0 : target.row + 1;
    let prefix = 0;
    for (let i = 0; i < outLineIndex; i++) prefix += fmt.lines[i].length + 1;
    const cell = fmt.pos[target.row][target.col];
    const cellStart = from + prefix + cell.start;
    const cellEnd = cellStart + cell.len;

    view.dispatch({
      changes: { from, to, insert: newText },
      // Select the cell's text so the next keystroke overwrites it; empty cells
      // just get a caret.
      selection:
        cell.len > 0
          ? EditorSelection.range(cellStart, cellEnd)
          : EditorSelection.cursor(cellStart),
      scrollIntoView: true,
      userEvent: "input.table",
    });
    return true;
  };
}

export function tableEditKeymap(): Extension {
  return keymap.of([
    { key: "Tab", run: tableCommand("next"), shift: tableCommand("prev") },
    { key: "Enter", run: tableCommand("down") },
  ]);
}
