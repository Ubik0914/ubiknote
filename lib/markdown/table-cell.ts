// Several lines — and so a list — inside one table cell.
//
// A GFM cell has no rows to give: the row ends at the newline, so anything
// stacked inside a cell has to be written on one line. `<br>` is the convention
// every Markdown editor already uses for that (Obsidian, GitHub, Typora), and
// it is what this module treats as the line separator: the file stays one line
// per row and stays readable elsewhere, while the app shows the lines stacked.
//
// A cell whose lines all start with a list marker is a list, and the renderer
// draws it as one (see rehype-table-lists.ts). The marker stays in the source —
// `- one<br>- two` is what the file says, and what another editor will show —
// because inventing a private syntax for it would be worse than the extra two
// characters.

/** Split a cell's stored text into the lines it displays. */
export function cellLines(source: string): string[] {
  return source.split(/<br\s*\/?>/i);
}

/** Join displayed lines back into what the cell stores. */
export function cellSource(lines: string[]): string {
  return lines.join("<br>");
}

export type CellMarker = {
  /** Leading spaces before the marker — what nests one item under another. */
  indent: number;
  ordered: boolean;
  /** The line with its marker removed. */
  rest: string;
};

const MARKER = /^([ \t]*)([-*+]|\d+[.)])[ \t]+(.*)$/;

/**
 * The list marker at the start of a cell's line, or null when the line has
 * none. The indent is what makes nesting possible: an item indented past the
 * one above it belongs under it.
 */
export function parseCellMarker(line: string): CellMarker | null {
  const m = MARKER.exec(line);
  if (!m) return null;
  return {
    indent: m[1].replace(/\t/g, "  ").length,
    ordered: /\d/.test(m[2]),
    rest: m[3],
  };
}

export type CellList = {
  ordered: boolean;
  /** Item text, marker removed. Nested items keep their own indent. */
  items: string[];
};

/**
 * The list a cell holds, or null when it isn't one. Every non-blank line has to
 * carry a marker: a cell that is mostly prose with one dash in it is prose, and
 * turning it into a one-item list would be a worse reading of what was written.
 *
 * Kinds may differ between levels (a numbered list under a bullet is ordinary
 * enough); it is the top level's kind that names the list.
 */
export function cellList(source: string): CellList | null {
  const lines = cellLines(source).filter((line) => line.trim() !== "");
  if (lines.length === 0) return null;
  const marks = lines.map(parseCellMarker);
  if (marks.some((m) => m === null)) return null;
  return {
    ordered: marks[0]!.ordered,
    items: marks.map((m) => m!.rest.trim()),
  };
}

/**
 * Make free-form text safe as a single pipe-table cell: newlines become `<br>`
 * so the row stays one line, and a bare `|` gets backslash-escaped (an
 * already-escaped `\|` from the source round-trips untouched).
 */
export function normalizeCellText(value: string): string {
  return cellSource(
    value
      .split("\n")
      // Only the trailing side is trimmed: leading spaces are what nest one
      // list item under another, and trimming them would flatten the list on
      // the next keystroke.
      .map((line) => line.replace(/(?<!\\)\|/g, "\\|").trimEnd())
      // A trailing break is what pressing Shift+Enter and stopping leaves
      // behind; it would render as an empty line forever.
      .filter((line, i, all) => line !== "" || (i > 0 && i < all.length - 1)),
  ).trim();
}

/** What pressing Enter inside a table cell should do. */
export type CellEnter = "break" | "down";

/**
 * Enter in a cell: leave for the row below, or break the line where the caret
 * is.
 *
 * On a keyboard, Enter leaves and Shift+Enter breaks — the commoner move gets
 * the bare key. A phone has no Shift, which made the break unreachable: every
 * Enter jumped to the next row and a cell could never hold two lines. So where
 * the pointer is a finger, Enter breaks instead. Nothing is lost there, since
 * moving to another cell is a tap, and tapping is how you got into this one.
 */
export function cellEnterAction({
  shiftKey,
  touch,
}: {
  shiftKey: boolean;
  touch: boolean;
}): CellEnter {
  return shiftKey || touch ? "break" : "down";
}

/**
 * A line of a cell, split into plain text and inline code spans.
 *
 * A code span is a run of backticks, its content, and a closing run of the
 * same length (CommonMark's rule, without its trimming of one space). An
 * unclosed run stays text, backticks and all.
 */
export type CellToken =
  | { kind: "text"; text: string }
  | { kind: "code"; fence: string; text: string };

export function cellTokens(line: string): CellToken[] {
  const out: CellToken[] = [];
  let i = 0;
  let text = "";
  while (i < line.length) {
    if (line[i] !== "`") {
      text += line[i];
      i++;
      continue;
    }
    let j = i;
    while (j < line.length && line[j] === "`") j++;
    const fence = line.slice(i, j);
    // The closing run: exactly as long, not part of a longer one.
    let k = j;
    let close = -1;
    while (k < line.length) {
      if (line[k] !== "`") {
        k++;
        continue;
      }
      let m = k;
      while (m < line.length && line[m] === "`") m++;
      if (m - k === fence.length) {
        close = k;
        break;
      }
      k = m;
    }
    if (close === -1 || close === j) {
      text += fence;
      i = j;
      continue;
    }
    if (text) out.push({ kind: "text", text });
    text = "";
    out.push({ kind: "code", fence, text: line.slice(j, close) });
    i = close + fence.length;
  }
  if (text) out.push({ kind: "text", text });
  return out;
}

/** True when any line of the cell has inline code to draw. */
export function cellHasCode(source: string): boolean {
  return source
    .split(/\n|<br\s*\/?>/i)
    .some((line) => cellTokens(line).some((t) => t.kind === "code"));
}

/**
 * Where a caret at `rendered` characters into the drawn cell (code spans
 * without their backticks) falls in the cell's text (backticks kept). Both
 * count a line break as one character: `text` is the cell as the editor
 * holds it, lines joined by "\n". A caret inside a code span stays inside
 * it; one at a span's end lands after its closing backticks.
 */
export function sourceOffsetForRendered(text: string, rendered: number): number {
  let r = 0;
  let s = 0;
  const lines = text.split("\n");
  for (let li = 0; li < lines.length; li++) {
    if (li > 0) {
      if (rendered <= r) return s;
      r += 1;
      s += 1;
    }
    for (const token of cellTokens(lines[li])) {
      const len = token.text.length;
      if (token.kind === "text") {
        if (rendered <= r + len) return s + (rendered - r);
        r += len;
        s += len;
      } else {
        const f = token.fence.length;
        if (rendered < r + len) return s + f + (rendered - r);
        r += len;
        s += len + 2 * f;
      }
    }
  }
  return s;
}
