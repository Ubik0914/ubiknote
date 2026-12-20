// Pure helpers for GFM pipe-table editing — parsing a table into a cell matrix,
// re-formatting it with aligned columns (Obsidian-style), and computing cell
// navigation (Tab / Shift+Tab / Enter). Kept free of CodeMirror imports so the
// logic is unit-testable; the editor glue lives in `table-edit.ts`.

// A cell's text may hold several lines (`<br>`-separated) and so a list; those
// rules live in table-cell.ts. Re-exported because `setCell` applies them and
// callers have always reached for `normalizeCellText` from here.
import { normalizeCellText } from "@/lib/markdown/table-cell";

export { normalizeCellText };

export type Align = "none" | "left" | "right" | "center";

export type Table = {
  header: string[];
  aligns: Align[];
  body: string[][];
  colCount: number;
};

// Display width that counts CJK / fullwidth / emoji as two columns, matching
// how a monospaced grid renders so the padded pipes actually line up.
function charWidth(cp: number): number {
  if (
    (cp >= 0x1100 && cp <= 0x115f) ||
    cp === 0x2329 ||
    cp === 0x232a ||
    (cp >= 0x2e80 && cp <= 0x303e) ||
    (cp >= 0x3041 && cp <= 0x33ff) ||
    (cp >= 0x3400 && cp <= 0x4dbf) ||
    (cp >= 0x4e00 && cp <= 0x9fff) ||
    (cp >= 0xa000 && cp <= 0xa4cf) ||
    (cp >= 0xac00 && cp <= 0xd7a3) ||
    (cp >= 0xf900 && cp <= 0xfaff) ||
    (cp >= 0xfe30 && cp <= 0xfe4f) ||
    (cp >= 0xff00 && cp <= 0xff60) ||
    (cp >= 0xffe0 && cp <= 0xffe6) ||
    (cp >= 0x1f300 && cp <= 0x1faff) ||
    (cp >= 0x20000 && cp <= 0x3fffd)
  ) {
    return 2;
  }
  return 1;
}

export function displayWidth(s: string): number {
  let w = 0;
  for (const ch of s) w += charWidth(ch.codePointAt(0)!);
  return w;
}

// Split a table row into trimmed cell strings, honouring a single leading /
// trailing border pipe and backslash-escaped pipes inside a cell.
export function splitCells(row: string): string[] {
  let s = row.trim();
  if (s.startsWith("|")) s = s.slice(1);
  if (s.length > 0 && s.endsWith("|") && !s.endsWith("\\|")) s = s.slice(0, -1);
  const cells: string[] = [];
  let cur = "";
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (ch === "\\" && i + 1 < s.length) {
      cur += ch + s[i + 1];
      i++;
      continue;
    }
    if (ch === "|") {
      cells.push(cur.trim());
      cur = "";
      continue;
    }
    cur += ch;
  }
  cells.push(cur.trim());
  return cells;
}

// A GFM delimiter row: every cell is dashes with optional leading/trailing
// colon (`---`, `:--`, `--:`, `:-:`), and there is at least one cell.
export function isDelimiterRow(line: string): boolean {
  if (!line.includes("-")) return false;
  const cells = splitCells(line);
  if (cells.length === 0) return false;
  return cells.every((c) => /^:?-+:?$/.test(c));
}

function parseAlign(cell: string): Align {
  const c = cell.trim();
  const left = c.startsWith(":");
  const right = c.endsWith(":");
  if (left && right) return "center";
  if (right) return "right";
  if (left) return "left";
  return "none";
}

// Parse a block of raw table lines (header, delimiter, body…) into a matrix.
export function parseTable(blockLines: string[]): Table {
  const header = splitCells(blockLines[0] ?? "");
  const delim = splitCells(blockLines[1] ?? "");
  const bodyRaw = blockLines.slice(2).map(splitCells);
  const colCount = Math.max(
    header.length,
    delim.length,
    ...bodyRaw.map((r) => r.length),
    1,
  );
  const aligns: Align[] = [];
  for (let c = 0; c < colCount; c++) aligns.push(parseAlign(delim[c] ?? ""));
  const norm = (r: string[]): string[] => {
    const a = r.slice(0, colCount);
    while (a.length < colCount) a.push("");
    return a;
  };
  return { header: norm(header), aligns, body: bodyRaw.map(norm), colCount };
}

export type CellPos = { start: number; len: number };

function makeRow(
  cells: string[],
  widths: number[],
  aligns: Align[],
): { line: string; pos: CellPos[] } {
  let line = "|";
  const pos: CellPos[] = [];
  for (let c = 0; c < widths.length; c++) {
    const text = cells[c] ?? "";
    const pad = Math.max(0, widths[c] - displayWidth(text));
    let leftPad = 0;
    let rightPad = 0;
    if (aligns[c] === "right") leftPad = pad;
    else if (aligns[c] === "center") {
      leftPad = Math.floor(pad / 2);
      rightPad = pad - leftPad;
    } else rightPad = pad;
    line += " ";
    const start = line.length + leftPad;
    line += " ".repeat(leftPad) + text + " ".repeat(rightPad) + " |";
    pos.push({ start, len: text.length });
  }
  return { line, pos };
}

function makeDelim(widths: number[], aligns: Align[]): string {
  let line = "|";
  for (let c = 0; c < widths.length; c++) {
    const w = widths[c];
    let dashes: string;
    if (aligns[c] === "center") dashes = ":" + "-".repeat(w - 2) + ":";
    else if (aligns[c] === "left") dashes = ":" + "-".repeat(w - 1);
    else if (aligns[c] === "right") dashes = "-".repeat(w - 1) + ":";
    else dashes = "-".repeat(w);
    line += " " + dashes + " |";
  }
  return line;
}

// Render a table back to aligned Markdown. `pos` is indexed by navigation row
// (0 = header, 1 = first body row, …) so the caller can locate a cell's text
// range; `lines` includes the delimiter row (which has no navigable cells).
export function formatTable(t: Table): { lines: string[]; pos: CellPos[][] } {
  const rows = [t.header, ...t.body];
  const widths: number[] = [];
  for (let c = 0; c < t.colCount; c++) {
    let w = 3;
    for (const r of rows) w = Math.max(w, displayWidth(r[c] ?? ""));
    widths.push(w);
  }
  const lines: string[] = [];
  const pos: CellPos[][] = [];
  const head = makeRow(t.header, widths, t.aligns);
  lines.push(head.line);
  pos.push(head.pos);
  lines.push(makeDelim(widths, t.aligns));
  for (const r of t.body) {
    const m = makeRow(r, widths, t.aligns);
    lines.push(m.line);
    pos.push(m.pos);
  }
  return { lines, pos };
}

// Which column (0-based) a character offset falls in, by counting the unescaped
// pipes before it and discounting a leading border pipe.
export function columnAt(line: string, ch: number): number {
  let pipes = 0;
  const limit = Math.min(ch, line.length);
  for (let i = 0; i < limit; i++) {
    if (line[i] === "\\") {
      i++;
      continue;
    }
    if (line[i] === "|") pipes++;
  }
  const hasLeadingPipe = /^\s*\|/.test(line);
  const col = hasLeadingPipe ? pipes - 1 : pipes;
  return col < 0 ? 0 : col;
}

export type NavKind = "next" | "prev" | "down";

// Move to the neighbouring cell. `next`/`prev` walk the row (wrapping into the
// next/previous row); `down` moves straight down the column. Overflowing the
// last row appends an empty body row (mutating `table.body`). Returns the target
// cell coordinates as (row, col) in navigation-row space.
export function navigate(
  table: Table,
  row: number,
  col: number,
  kind: NavKind,
): { row: number; col: number } {
  const totalNav = 1 + table.body.length;
  const addBody = () => table.body.push(new Array(table.colCount).fill(""));
  let r = row;
  let c = col;
  if (kind === "next") {
    c++;
    if (c >= table.colCount) {
      c = 0;
      r++;
      if (r >= totalNav) {
        addBody();
        r = table.body.length;
      }
    }
  } else if (kind === "prev") {
    c--;
    if (c < 0) {
      if (r <= 0) {
        r = 0;
        c = 0;
      } else {
        r--;
        c = table.colCount - 1;
      }
    }
  } else {
    r++;
    if (r >= totalNav) {
      addBody();
      r = table.body.length;
    }
  }
  return { row: r, col: c };
}

// --- Structural edits (mutate a parsed Table in place) -----------------------
// Used by the live table widget's Notion-style row/column handles; kept pure so
// they're unit-testable. Callers re-format with `formatTable` afterwards.

/** Insert an empty body row at body index `at` (clamped to 0..body.length). */
export function insertRow(t: Table, at: number): void {
  const i = Math.max(0, Math.min(at, t.body.length));
  t.body.splice(i, 0, new Array<string>(t.colCount).fill(""));
}

/** Delete body row `at`. The header row can't be deleted. */
export function deleteRow(t: Table, at: number): boolean {
  if (at < 0 || at >= t.body.length) return false;
  t.body.splice(at, 1);
  return true;
}

/** Insert an empty column at index `at` (clamped to 0..colCount). */
export function insertColumn(t: Table, at: number): void {
  const i = Math.max(0, Math.min(at, t.colCount));
  t.header.splice(i, 0, "");
  t.aligns.splice(i, 0, "none");
  for (const row of t.body) row.splice(i, 0, "");
  t.colCount += 1;
}

/** Delete column `at`; refused when it's the last remaining column. */
export function deleteColumn(t: Table, at: number): boolean {
  if (t.colCount <= 1 || at < 0 || at >= t.colCount) return false;
  t.header.splice(at, 1);
  t.aligns.splice(at, 1);
  for (const row of t.body) row.splice(at, 1);
  t.colCount -= 1;
  return true;
}

function arrayMove<T>(a: T[], from: number, to: number): void {
  const [item] = a.splice(from, 1);
  a.splice(to, 0, item);
}

/**
 * Move body row `from` to index `to`, both in body-row space (0 = the first row
 * under the header). A plain array move: `to` is where the row ends up *after*
 * it has been lifted out, so dragging row 0 down past row 1 means `to === 1`.
 * The header isn't a row here and never moves.
 */
export function moveRow(t: Table, from: number, to: number): boolean {
  if (from < 0 || from >= t.body.length) return false;
  const dest = Math.max(0, Math.min(to, t.body.length - 1));
  if (dest === from) return false;
  arrayMove(t.body, from, dest);
  return true;
}

/**
 * Move column `from` to index `to` — header text, alignment, and every body
 * cell travel together, so the column keeps its identity.
 */
export function moveColumn(t: Table, from: number, to: number): boolean {
  if (from < 0 || from >= t.colCount) return false;
  const dest = Math.max(0, Math.min(to, t.colCount - 1));
  if (dest === from) return false;
  arrayMove(t.header, from, dest);
  arrayMove(t.aligns, from, dest);
  for (const row of t.body) arrayMove(row, from, dest);
  return true;
}

/** Set a column's alignment (rendered as `:--` / `:-:` / `--:`). */
export function setColumnAlign(t: Table, at: number, align: Align): boolean {
  if (at < 0 || at >= t.colCount) return false;
  t.aligns[at] = align;
  return true;
}



/** Set a cell's text; `row` 0 is the header, 1+ are body rows. */
export function setCell(
  t: Table,
  row: number,
  col: number,
  value: string,
): boolean {
  if (col < 0 || col >= t.colCount) return false;
  const v = normalizeCellText(value);
  if (row === 0) {
    t.header[col] = v;
    return true;
  }
  const r = t.body[row - 1];
  if (!r) return false;
  r[col] = v;
  return true;
}

// Grow a contiguous block of non-blank pipe lines around `index` (0-based) and
// confirm it's a real table (header + a delimiter row as its second line).
// Returns the inclusive [start, end] line range, or null when `index` isn't in
// a table.
export function findTableBlock(
  lines: string[],
  index: number,
): { start: number; end: number } | null {
  if (index < 0 || index >= lines.length) return null;
  if (!lines[index].includes("|") || lines[index].trim() === "") return null;
  let start = index;
  let end = index;
  while (start > 0 && lines[start - 1].includes("|") && lines[start - 1].trim() !== "") {
    start--;
  }
  while (
    end < lines.length - 1 &&
    lines[end + 1].includes("|") &&
    lines[end + 1].trim() !== ""
  ) {
    end++;
  }
  if (end - start < 1) return null;
  if (!isDelimiterRow(lines[start + 1])) return null;
  return { start, end };
}

// Rewrite the table containing the 1-based `line` by mutating its parsed model,
// then splice the reformatted block back into the text. Returns the new text,
// or null when `line` isn't inside a table. `mutate` receives the parsed table
// and edits it in place (add a row, add a column, …).
function editTableAtLine(
  text: string,
  line: number,
  mutate: (t: Table) => void,
): string | null {
  const lines = text.split("\n");
  const block = findTableBlock(lines, line - 1);
  if (!block) return null;
  const table = parseTable(lines.slice(block.start, block.end + 1));
  mutate(table);
  const { lines: out } = formatTable(table);
  return [
    ...lines.slice(0, block.start),
    ...out,
    ...lines.slice(block.end + 1),
  ].join("\n");
}

/** Append an empty body row to the table at `line` (1-based). */
export function addRowAtLine(text: string, line: number): string | null {
  return editTableAtLine(text, line, (t) => {
    t.body.push(new Array(t.colCount).fill(""));
  });
}

/** Append an empty (left-aligned by default) column to the table at `line`. */
export function addColumnAtLine(text: string, line: number): string | null {
  return editTableAtLine(text, line, (t) => {
    t.header.push("");
    t.aligns.push("none");
    for (const row of t.body) row.push("");
    t.colCount += 1;
  });
}
