import { describe, expect, it } from "vitest";

import {
  NO_VALUE,
  boardColumns,
  columnsFor,
  dayOf,
  monthGrid,
  moveDay,
  parseBaseSpec,
  rowsFor,
  yamlScalar,
} from "@/lib/database/base";

const note = (path: string, fm: string, body = "") => ({ path, content: `---\n${fm}\n---\n${body}` });
const NOTES = [
  note("Books/A.md", "type: 本\nstatus: 読了\nauthor: X\nrating: 5\ntags: [book, fav]"),
  note("Books/B.md", "type: 本\nstatus: 読書中\nauthor: Y\nrating: 3", "#book"),
  note("Books/C.md", "type: 本\nauthor: Z"),
  note("Other/D.md", "status: 読了"),
  note(".archive/E.md", "type: 本"),
];

describe("parseBaseSpec", () => {
  it("reads every key and reports what it could not", () => {
    const s = parseBaseSpec("from: Books\ntag: #book\nview: board\ngroup: status\ncolumns: 未着手, 読書中, 読了\nsort: rating desc\nbogus\nview: grid");
    expect(s).toMatchObject({ from: ["Books"], tags: ["book"], view: "board", columns: ["未着手", "読書中", "読了"], sort: { field: "rating", desc: true } });
    expect(s.problems).toEqual(["bogus", "view: grid"]);
  });
});

describe("rowsFor", () => {
  it("chooses by folder, type and tag, skipping dot-folders and itself", () => {
    expect(rowsFor(NOTES, parseBaseSpec("from: Books")).map((r) => r.name)).toEqual(["A", "B", "C"]);
    expect(rowsFor(NOTES, parseBaseSpec("tag: book")).map((r) => r.name)).toEqual(["A", "B"]);
    expect(rowsFor(NOTES, parseBaseSpec("type: 本"), "Books/A.md").map((r) => r.name)).toEqual(["B", "C"]);
  });
  it("sorts by a field, blanks last", () => {
    expect(rowsFor(NOTES, parseBaseSpec("from: Books\nsort: rating desc")).map((r) => r.name)).toEqual(["A", "B", "C"]);
  });
});

describe("layout", () => {
  const rows = rowsFor(NOTES, parseBaseSpec("from: Books"));
  it("picks columns from the notes", () => {
    expect(columnsFor(rows, parseBaseSpec("from: Books"))[0]).toBe("author");
  });
  it("lays a board out in the listed order, then others, then no value", () => {
    const cols = boardColumns(rows, parseBaseSpec("columns: 未着手, 読了"));
    expect(cols.map((c) => [c.value, c.rows.map((r) => r.name)])).toEqual([
      ["未着手", []],
      ["読了", ["A"]],
      ["読書中", ["B"]],
      [NO_VALUE, ["C"]],
    ]);
  });
  it("moves a date and keeps its time", () => {
    expect(dayOf("2026-12-20 09:00")).toBe("2026-12-20");
    expect(moveDay("2026-12-20 09:00", "2026-12-24")).toBe("2026-12-24 09:00");
    expect(moveDay(undefined, "2026-12-24")).toBe("2026-12-24");
  });
  it("lays a month out in whole weeks from Monday", () => {
    const g = monthGrid(2026, 11);
    expect(g[0][0]).toBe("2026-11-30");
    expect(g.every((w) => w.length === 7)).toBe(true);
    expect(g.flat()).toContain("2026-12-31");
  });
});

describe("yamlScalar", () => {
  it("quotes only what YAML would read differently", () => {
    expect(yamlScalar("読了")).toBe("読了");
    expect(yamlScalar("2026-12-24")).toBe("2026-12-24");
    expect(yamlScalar("a: b")).toBe('"a: b"');
    expect(yamlScalar("[x]")).toBe('"[x]"');
    expect(yamlScalar("x #y")).toBe('"x #y"');
    expect(yamlScalar("")).toBe('""');
  });
  it("keeps list keys and an excerpt", () => {
    const [a] = rowsFor([{ path: "A.md", content: "---\ntags: [x, y]\n---\n# Title\n- item **bold**" }], parseBaseSpec(""));
    expect(a.listKeys).toEqual(["tags"]);
    expect(a.excerpt).toBe("Title item bold");
  });
});
