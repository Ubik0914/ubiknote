import { describe, expect, it } from "vitest";

import {
  addColumnAtLine,
  addRowAtLine,
  columnAt,
  deleteColumn,
  deleteRow,
  displayWidth,
  findTableBlock,
  formatTable,
  insertColumn,
  insertRow,
  isDelimiterRow,
  moveColumn,
  moveRow,
  navigate,
  normalizeCellText,
  parseTable,
  setCell,
  setColumnAlign,
  splitCells,
} from "@/lib/markdown/table";

describe("splitCells", () => {
  it("drops border pipes and trims", () => {
    expect(splitCells("| a | b |")).toEqual(["a", "b"]);
    expect(splitCells("a | b")).toEqual(["a", "b"]);
  });
  it("keeps escaped pipes inside a cell", () => {
    expect(splitCells("| a \\| b | c |")).toEqual(["a \\| b", "c"]);
  });
});

describe("isDelimiterRow", () => {
  it("recognises alignment delimiters", () => {
    expect(isDelimiterRow("| --- | :--: | ---: |")).toBe(true);
    expect(isDelimiterRow("|:-|-:|")).toBe(true);
  });
  it("rejects non-delimiter rows", () => {
    expect(isDelimiterRow("| a | b |")).toBe(false);
    expect(isDelimiterRow("| | |")).toBe(false);
    expect(isDelimiterRow("plain text")).toBe(false);
  });
});

describe("displayWidth", () => {
  it("counts CJK as two columns", () => {
    expect(displayWidth("ab")).toBe(2);
    expect(displayWidth("あ")).toBe(2);
    expect(displayWidth("日本語")).toBe(6);
  });
});

describe("parseTable", () => {
  it("reads header, aligns and body, padding ragged rows", () => {
    const t = parseTable(["| Name | Age |", "| :--- | --: |", "| Bob |"]);
    expect(t.colCount).toBe(2);
    expect(t.header).toEqual(["Name", "Age"]);
    expect(t.aligns).toEqual(["left", "right"]);
    expect(t.body).toEqual([["Bob", ""]]);
  });
});

describe("formatTable", () => {
  it("aligns columns to their widest cell", () => {
    const t = parseTable(["|Name|Age|", "|-|-|", "|Bob|30|", "|Alexander|1|"]);
    const { lines } = formatTable(t);
    expect(lines).toEqual([
      "| Name      | Age |",
      "| --------- | --- |",
      "| Bob       | 30  |",
      "| Alexander | 1   |",
    ]);
  });

  it("honours alignment markers in the delimiter", () => {
    const t = parseTable(["| a | b | c |", "| :- | -: | :-: |", "| 1 | 2 | 3 |"]);
    const { lines } = formatTable(t);
    expect(lines[1]).toBe("| :-- | --: | :-: |");
    // right-aligned column pads on the left, centered splits the padding.
    expect(lines[2]).toBe("| 1   |   2 |  3  |");
  });

  it("keeps CJK columns aligned by display width", () => {
    const t = parseTable(["| k | v |", "| - | - |", "| 名前 | x |"]);
    const { lines } = formatTable(t);
    expect(lines[0]).toBe("| k    | v   |");
    expect(lines[2]).toBe("| 名前 | x   |");
  });

  it("reports the caret range of each cell's text", () => {
    const t = parseTable(["| ab | c |", "| - | - |"]);
    const { lines, pos } = formatTable(t);
    // header line: "| ab  | c |" — "ab" starts at index 2.
    expect(lines[0].slice(pos[0][0].start, pos[0][0].start + pos[0][0].len)).toBe("ab");
    expect(lines[0].slice(pos[0][1].start, pos[0][1].start + pos[0][1].len)).toBe("c");
  });
});

describe("columnAt", () => {
  const line = "| aa | bb | cc |";
  it("maps offsets to columns", () => {
    expect(columnAt(line, 3)).toBe(0); // inside "aa"
    expect(columnAt(line, 8)).toBe(1); // inside "bb"
    expect(columnAt(line, 13)).toBe(2); // inside "cc"
  });
  it("clamps before the leading pipe to the first column", () => {
    expect(columnAt(line, 0)).toBe(0);
  });
});

describe("navigate", () => {
  it("Tab walks the row then wraps to the next", () => {
    const t = parseTable(["| a | b |", "| - | - |", "| 1 | 2 |"]);
    expect(navigate(t, 0, 0, "next")).toEqual({ row: 0, col: 1 });
    expect(navigate(t, 0, 1, "next")).toEqual({ row: 1, col: 0 });
  });

  it("Tab past the last cell appends a new empty row", () => {
    const t = parseTable(["| a | b |", "| - | - |", "| 1 | 2 |"]);
    const target = navigate(t, 1, 1, "next");
    expect(target).toEqual({ row: 2, col: 0 });
    expect(t.body).toHaveLength(2);
    expect(t.body[1]).toEqual(["", ""]);
  });

  it("Enter moves down and adds a row past the end", () => {
    const t = parseTable(["| a | b |", "| - | - |", "| 1 | 2 |"]);
    expect(navigate(t, 0, 1, "down")).toEqual({ row: 1, col: 1 });
    const target = navigate(t, 1, 1, "down");
    expect(target).toEqual({ row: 2, col: 1 });
    expect(t.body).toHaveLength(2);
  });

  it("Shift+Tab wraps to the previous row and stops at the first cell", () => {
    const t = parseTable(["| a | b |", "| - | - |", "| 1 | 2 |"]);
    expect(navigate(t, 1, 0, "prev")).toEqual({ row: 0, col: 1 });
    expect(navigate(t, 0, 0, "prev")).toEqual({ row: 0, col: 0 });
  });
});

describe("findTableBlock", () => {
  const lines = ["# title", "", "| a | b |", "| - | - |", "| 1 | 2 |", "", "text"];
  it("detects the block from any of its lines", () => {
    expect(findTableBlock(lines, 2)).toEqual({ start: 2, end: 4 }); // header
    expect(findTableBlock(lines, 3)).toEqual({ start: 2, end: 4 }); // delimiter
    expect(findTableBlock(lines, 4)).toEqual({ start: 2, end: 4 }); // body
  });
  it("returns null off a table or without a delimiter row", () => {
    expect(findTableBlock(lines, 0)).toBeNull();
    expect(findTableBlock(lines, 6)).toBeNull();
    expect(findTableBlock(["| a | b |", "| c | d |"], 0)).toBeNull();
  });
});

describe("addRowAtLine / addColumnAtLine", () => {
  const doc = ["intro", "", "| a | b |", "| - | - |", "| 1 | 2 |"].join("\n");

  it("appends an empty row, reformatting the block and keeping the rest", () => {
    const out = addRowAtLine(doc, 3); // header line (1-based)
    expect(out).toBe(
      ["intro", "", "| a   | b   |", "| --- | --- |", "| 1   | 2   |", "|     |     |"].join("\n"),
    );
  });

  it("appends an empty left-aligned column", () => {
    const out = addColumnAtLine(doc, 5); // a body line still resolves the block
    expect(out).toBe(
      ["intro", "", "| a   | b   |     |", "| --- | --- | --- |", "| 1   | 2   |     |"].join("\n"),
    );
  });

  it("returns null when the line isn't in a table", () => {
    expect(addRowAtLine(doc, 1)).toBeNull();
    expect(addColumnAtLine(doc, 1)).toBeNull();
  });
});

describe("structural edits (insert/delete row/column, setCell)", () => {
  const base = () => parseTable(["| a | b |", "| - | - |", "| 1 | 2 |", "| 3 | 4 |"]);

  it("inserts an empty body row at an index (clamped)", () => {
    const t = base();
    insertRow(t, 1);
    expect(t.body).toEqual([["1", "2"], ["", ""], ["3", "4"]]);
    insertRow(t, 99); // clamps to the end
    expect(t.body[3]).toEqual(["", ""]);
  });

  it("deletes a body row but never the header", () => {
    const t = base();
    expect(deleteRow(t, 0)).toBe(true);
    expect(t.body).toEqual([["3", "4"]]);
    expect(deleteRow(t, 5)).toBe(false);
    expect(deleteRow(t, -1)).toBe(false);
  });

  it("inserts a column through header, aligns, and body", () => {
    const t = base();
    insertColumn(t, 1);
    expect(t.header).toEqual(["a", "", "b"]);
    expect(t.aligns).toEqual(["none", "none", "none"]);
    expect(t.body).toEqual([["1", "", "2"], ["3", "", "4"]]);
    expect(t.colCount).toBe(3);
  });

  it("deletes a column but refuses to delete the last one", () => {
    const t = base();
    expect(deleteColumn(t, 0)).toBe(true);
    expect(t.header).toEqual(["b"]);
    expect(t.body).toEqual([["2"], ["4"]]);
    expect(t.colCount).toBe(1);
    expect(deleteColumn(t, 0)).toBe(false);
  });

  it("moves a body row, carrying its cells", () => {
    const t = base();
    expect(moveRow(t, 0, 1)).toBe(true);
    expect(t.body).toEqual([["3", "4"], ["1", "2"]]);
    // Nowhere to go, so nothing happens — and the caller skips the rewrite.
    expect(moveRow(t, 1, 1)).toBe(false);
    expect(moveRow(t, 5, 0)).toBe(false);
    // Past the end clamps to the last row rather than dropping the row.
    expect(moveRow(t, 0, 9)).toBe(true);
    expect(t.body).toEqual([["1", "2"], ["3", "4"]]);
  });

  it("moves a column with its header, alignment, and every cell", () => {
    const t = parseTable(["| a | b | c |", "| - | :-: | --: |", "| 1 | 2 | 3 |"]);
    expect(moveColumn(t, 2, 0)).toBe(true);
    expect(t.header).toEqual(["c", "a", "b"]);
    expect(t.aligns).toEqual(["right", "none", "center"]);
    expect(t.body).toEqual([["3", "1", "2"]]);
    expect(t.colCount).toBe(3);
    expect(moveColumn(t, 1, 1)).toBe(false);
    expect(moveColumn(t, -1, 0)).toBe(false);
  });

  it("sets column alignment", () => {
    const t = base();
    expect(setColumnAlign(t, 1, "center")).toBe(true);
    expect(t.aligns[1]).toBe("center");
    expect(setColumnAlign(t, 9, "left")).toBe(false);
  });

  it("sets header and body cells with normalization", () => {
    const t = base();
    expect(setCell(t, 0, 0, " Title ")).toBe(true);
    expect(t.header[0]).toBe("Title");
    expect(setCell(t, 2, 1, "x\ny")).toBe(true);
    expect(t.body[1][1]).toBe("x<br>y");
    expect(setCell(t, 9, 0, "z")).toBe(false);
    expect(setCell(t, 0, 9, "z")).toBe(false);
  });
});

describe("normalizeCellText", () => {
  it("keeps newlines as <br> and escapes bare pipes, keeping escaped ones", () => {
    // A row is one line, so a cell's own lines are carried as <br> — see
    // lib/markdown/table-cell.ts for the whole story.
    expect(normalizeCellText("a\nb")).toBe("a<br>b");
    expect(normalizeCellText("a | b")).toBe("a \\| b");
    expect(normalizeCellText("a \\| b")).toBe("a \\| b");
    expect(normalizeCellText("  padded  ")).toBe("padded");
  });
});
