// Live table widgets with Notion-style editing. A pipe table renders as a real
// table whose cells are directly editable: each cell hosts a small
// contentEditable island that writes every change back to the Markdown source,
// Tab / Shift+Tab / Enter walk the cells (growing the table past the last
// row), hovering a column header or a row reveals a handle that opens an
// insert/delete/align menu, and the Obsidian-style "+" bars still append a
// row/column. The raw source stays reachable via the ‹› button, which places
// the caret inside the block and reveals the source as before.
//
// Two CodeMirror constraints shape this file:
// - Block widgets must be provided from a StateField (ViewPlugins are
//   rejected), so the decorations live in `tableField` below.
// - The widget's `ignoreEvent()` returns true, which makes CM's DOM observer
//   ignore both mutations and selection changes inside the widget — that is
//   what lets a nested contentEditable cell hold focus and a caret without CM
//   trying to map them back into the document.
//
// Committing on every input would normally rebuild the widget DOM and drop
// focus mid-word; `updateDOM` patches the existing DOM in place instead and
// never touches the focused cell (whose DOM text may legitimately differ from
// the committed source, e.g. a trailing space the formatter trims).

import {
  type EditorState,
  type Extension,
  RangeSetBuilder,
  StateField,
  type Text,
} from "@codemirror/state";
import {
  Decoration,
  type DecorationSet,
  EditorView,
  WidgetType,
} from "@codemirror/view";

import { fenceBlocks } from "@/lib/markdown/fence-widgets";
import {
  cellEnterAction,
  cellHasCode,
  cellLines,
  cellTokens,
  normalizeCellText,
  sourceOffsetForRendered,
} from "@/lib/markdown/table-cell";
import {
  closeDomMenu,
  type MenuEntry,
  openDomMenu,
} from "@/lib/markdown/dom-menu";
import { blockEntry } from "@/lib/markdown/line-motion";
import {
  type Align,
  type Table,
  deleteColumn,
  deleteRow,
  findTableBlock,
  formatTable,
  insertColumn,
  insertRow,
  isDelimiterRow,
  moveColumn,
  moveRow,
  navigate,
  parseTable,
  setCell,
  setColumnAlign,
} from "@/lib/markdown/table";

type TableData = {
  header: string[];
  body: string[][];
  aligns: Align[];
  /** 1-based document line of the table's header row. */
  startLine: number;
};

function keyOf(d: TableData): string {
  return JSON.stringify(d);
}

function linesOf(doc: Text): string[] {
  const out: string[] = [];
  for (let i = 1; i <= doc.lines; i++) out.push(doc.line(i).text);
  return out;
}

// Rewrite the table whose header is at 1-based `startLine` by mutating its
// parsed model, replacing only the block's lines. Skips the dispatch when the
// mutation refuses (returns false) or produces identical text, so callers can
// fire it freely (e.g. on every cell input).
function editTable(
  view: EditorView,
  startLine: number,
  mutate: (t: Table) => boolean | void,
): boolean {
  const lines = linesOf(view.state.doc);
  const block = findTableBlock(lines, startLine - 1);
  if (!block) return false;
  const table = parseTable(lines.slice(block.start, block.end + 1));
  if (mutate(table) === false) return false;
  const out = formatTable(table).lines.join("\n");
  const from = view.state.doc.line(block.start + 1).from;
  const to = view.state.doc.line(block.end + 1).to;
  if (view.state.sliceDoc(from, to) === out) return false;
  view.dispatch({ changes: { from, to, insert: out }, userEvent: "input.table" });
  return true;
}

// Put the caret on the table's header line so the widget reverts to raw
// Markdown (the ‹› button's "edit as source" escape hatch).
function revealSource(view: EditorView, startLine: number) {
  const line = view.state.doc.line(Math.min(startLine, view.state.doc.lines));
  view.dispatch({ selection: { anchor: line.from }, scrollIntoView: true });
  view.focus();
}

function alignCell(el: HTMLElement, align: Align) {
  el.style.textAlign =
    align === "right" ? "right" : align === "center" ? "center" : "";
}

// contenteditable="plaintext-only" keeps rich clipboard content out of cells;
// fall back to "true" where unsupported (the commit path flattens to text
// anyway). Lazy so importing this module in Node (tests) doesn't touch DOM.
let plaintextEditable: string | null = null;
function editableMode(): string {
  if (plaintextEditable == null) {
    const probe = document.createElement("div");
    try {
      probe.contentEditable = "plaintext-only";
      plaintextEditable = "plaintext-only";
    } catch {
      plaintextEditable = "true";
    }
  }
  return plaintextEditable;
}

/**
 * Whether the thing doing the pointing is a finger.
 *
 * The same axis the stylesheet's `touch:` variant uses (app/globals.css) —
 * `(pointer: coarse)`, not a width — so a tablet with a trackpad case keeps
 * the keyboard's behaviour, which is the point of asking this way. Read on
 * every press rather than cached, since that case can be attached mid-session;
 * the MediaQueryList itself is lazy so importing this module in Node (tests)
 * touches no DOM.
 */
let coarsePointer: MediaQueryList | null = null;
function touchPointer(): boolean {
  if (typeof window === "undefined" || !window.matchMedia) return false;
  coarsePointer ??= window.matchMedia("(pointer: coarse)");
  return coarsePointer.matches;
}

function cellSpan(row: number, col: number, text: string): HTMLSpanElement {
  const span = document.createElement("span");
  span.className = "wsd-cm-cell";
  span.dataset.row = String(row);
  span.dataset.col = String(col);
  span.setAttribute("contenteditable", editableMode());
  // On a phone Enter breaks the line here rather than leaving the cell (see
  // the keydown handler), so ask the software keyboard for a return key that
  // says so instead of "Go".
  if (touchPointer()) span.setAttribute("enterkeyhint", "enter");
  span.spellcheck = false;
  writeCell(span, text);
  return span;
}

// A cell's source and its DOM differ in exactly one way: the source carries its
// line breaks as `<br>` text (a table row is one line — see table-cell.ts),
// while the DOM carries real <br> elements so the lines actually stack.

/**
 * Put a cell's source into the DOM, `<br>` becoming real breaks.
 *
 * A cell with inline code is drawn — each `` `code` `` span as the same chip
 * the editor shows in the body — while it is not being typed in, and holds
 * its plain text, backticks and all, while it is (see `unrenderCell`). Drawn,
 * the source is kept on the span (`data-src`), which is what `readCell`
 * answers with, so nothing drawn is ever read back as text.
 */
function writeCell(span: HTMLElement, source: string) {
  span.dataset.src = source;
  if (span.ownerDocument.activeElement !== span && cellHasCode(source)) {
    renderCell(span, source);
    return;
  }
  delete span.dataset.rendered;
  span.textContent = "";
  cellLines(source).forEach((line, i) => {
    if (i > 0) span.appendChild(document.createElement("br"));
    if (line !== "") span.appendChild(document.createTextNode(line));
  });
}

/** Draw a cell's inline code as chips. */
function renderCell(span: HTMLElement, source: string) {
  const doc = span.ownerDocument;
  span.dataset.rendered = "1";
  span.textContent = "";
  cellLines(source).forEach((line, i) => {
    if (i > 0) span.appendChild(doc.createElement("br"));
    for (const token of cellTokens(line)) {
      if (token.kind === "text") {
        span.appendChild(doc.createTextNode(token.text));
      } else {
        const code = doc.createElement("code");
        code.className = "cm-lp-code wsd-cm-cell-code";
        code.textContent = token.text;
        span.appendChild(code);
      }
    }
  });
}

/** The character offset of a DOM position inside a cell, breaks counting one. */
function offsetAt(span: HTMLElement, node: Node, offset: number): number {
  const probe = span.ownerDocument.createRange();
  probe.selectNodeContents(span);
  probe.setEnd(node, offset);
  const holder = span.ownerDocument.createElement("span");
  holder.appendChild(probe.cloneContents());
  return readCell(holder).length;
}

/** Select from `start` to `end` characters into a plain cell. */
function selectOffsets(span: HTMLElement, start: number, end: number) {
  const doc = span.ownerDocument;
  const sel = doc.defaultView?.getSelection();
  if (!sel) return;
  const at = (target: number): [Node, number] => {
    let seen = 0;
    const nodes = Array.from(span.childNodes);
    for (let i = 0; i < nodes.length; i++) {
      const node = nodes[i];
      const len = node.nodeType === Node.TEXT_NODE ? (node.nodeValue ?? "").length : 1;
      if (target <= seen + len) {
        if (node.nodeType === Node.TEXT_NODE) return [node, target - seen];
        return [span, target <= seen ? i : i + 1];
      }
      seen += len;
    }
    return [span, nodes.length];
  };
  const range = doc.createRange();
  const [sn, so] = at(start);
  const [en, eo] = at(end);
  range.setStart(sn, so);
  range.setEnd(en, eo);
  sel.removeAllRanges();
  sel.addRange(range);
}

/**
 * Turn a drawn cell back into its text, for typing: the backticks return,
 * and the caret (or selection) stays on the character it was on.
 */
function unrenderCell(span: HTMLElement) {
  if (span.dataset.rendered !== "1") return;
  const source = span.dataset.src ?? "";
  const text = cellLines(source).join("\n");
  const sel = span.ownerDocument.defaultView?.getSelection();
  let start: number | null = null;
  let end: number | null = null;
  if (sel && sel.rangeCount > 0) {
    const range = sel.getRangeAt(0);
    if (span.contains(range.startContainer) && span.contains(range.endContainer)) {
      const from = offsetAt(span, range.startContainer, range.startOffset);
      const to = offsetAt(span, range.endContainer, range.endOffset);
      const drawn = offsetAt(span, span, span.childNodes.length);
      if (from === 0 && to === drawn && to > 0) {
        // All of it selected (Tab into a cell) stays all of it, backticks too.
        start = 0;
        end = text.length;
      } else {
        start = sourceOffsetForRendered(text, from);
        end = sourceOffsetForRendered(text, to);
      }
    }
  }
  delete span.dataset.rendered;
  span.textContent = "";
  cellLines(source).forEach((line, i) => {
    if (i > 0) span.appendChild(span.ownerDocument.createElement("br"));
    if (line !== "") span.appendChild(span.ownerDocument.createTextNode(line));
  });
  if (start !== null && end !== null) selectOffsets(span, start, end);
  else placeCaretAtEnd(span);
}

/** Read a cell back out of the DOM, real breaks becoming `<br>`. */
function readCell(span: HTMLElement): string {
  // Drawn, the DOM is the picture, not the text: answer with the source.
  if (span.dataset.rendered === "1") return cellLines(span.dataset.src ?? "").join("\n");
  let out = "";
  for (const node of Array.from(span.childNodes)) {
    if (node.nodeType === Node.TEXT_NODE) out += node.nodeValue ?? "";
    else if (node instanceof HTMLBRElement) out += "\n";
    else if (node instanceof HTMLElement) out += node.innerText ?? node.textContent ?? "";
  }
  // A contentEditable ends a trailing line with a <br> that isn't content.
  return out.replace(/\n$/, "");
}

function handleButton(cls: string, title: string, glyph: string): HTMLButtonElement {
  const btn = document.createElement("button");
  btn.type = "button";
  btn.tabIndex = -1;
  btn.className = `wsd-cm-handle ${cls}`;
  btn.title = title;
  btn.setAttribute("aria-label", title);
  btn.contentEditable = "false";
  btn.textContent = glyph;
  return btn;
}

// Build the <table> element for `data`. Shared by toDOM and the structural
// branch of syncTable so a rebuilt table is always identical to a fresh one.
function buildTableEl(data: TableData): HTMLTableElement {
  const { header, body, aligns } = data;
  const table = document.createElement("table");

  const thead = document.createElement("thead");
  const htr = document.createElement("tr");
  header.forEach((cell, c) => {
    const th = document.createElement("th");
    alignCell(th, aligns[c] ?? "none");
    const handle = handleButton(
      "wsd-cm-handle-col",
      "列メニュー（ドラッグで移動）",
      "⋯",
    );
    handle.dataset.col = String(c);
    th.appendChild(handle);
    th.appendChild(cellSpan(0, c, cell));
    htr.appendChild(th);
  });
  thead.appendChild(htr);
  table.appendChild(thead);

  const tbody = document.createElement("tbody");
  body.forEach((cells, r) => {
    const tr = document.createElement("tr");
    cells.forEach((cell, c) => {
      const td = document.createElement("td");
      alignCell(td, aligns[c] ?? "none");
      if (c === 0) {
        const handle = handleButton(
          "wsd-cm-handle-row",
          "行メニュー（ドラッグで移動）",
          "⋮",
        );
        handle.dataset.bodyRow = String(r);
        td.appendChild(handle);
      }
      td.appendChild(cellSpan(r + 1, c, cell));
      tr.appendChild(td);
    });
    tbody.appendChild(tr);
  });
  table.appendChild(tbody);
  return table;
}

function placeCaretAtEnd(el: HTMLElement) {
  const sel = el.ownerDocument.defaultView?.getSelection();
  if (!sel) return;
  const range = el.ownerDocument.createRange();
  range.selectNodeContents(el);
  range.collapse(false);
  sel.removeAllRanges();
  sel.addRange(range);
}

function selectAllOf(el: HTMLElement) {
  const sel = el.ownerDocument.defaultView?.getSelection();
  if (!sel) return;
  const range = el.ownerDocument.createRange();
  range.selectNodeContents(el);
  sel.removeAllRanges();
  sel.addRange(range);
}

// Reflect `data` into an existing widget DOM. Same shape → patch cell texts in
// place, skipping the focused cell (it holds the user's in-progress text);
// different shape (row/column added or removed) → rebuild the <table>,
// carrying the focused cell's text and focus across by coordinates.
function syncTable(wrap: HTMLElement, data: TableData) {
  wrap.dataset.startLine = String(data.startLine);
  const table = wrap.querySelector(".cm-lp-table > table");
  if (!(table instanceof HTMLTableElement)) return;
  const doc = wrap.ownerDocument;
  const headSpans = table.querySelectorAll("thead .wsd-cm-cell");
  const bodyRows = table.querySelectorAll("tbody tr");
  const sameShape =
    headSpans.length === data.header.length &&
    bodyRows.length === data.body.length;

  if (!sameShape) {
    const active = doc.activeElement;
    let keep: { row: string; col: string; text: string } | null = null;
    if (
      active instanceof HTMLElement &&
      wrap.contains(active) &&
      active.classList.contains("wsd-cm-cell")
    ) {
      keep = {
        row: active.dataset.row ?? "0",
        col: active.dataset.col ?? "0",
        text: normalizeCellText(readCell(active)),
      };
    }
    const next = buildTableEl(data);
    table.replaceWith(next);
    if (keep) {
      const span = next.querySelector(
        `.wsd-cm-cell[data-row="${keep.row}"][data-col="${keep.col}"]`,
      );
      if (span instanceof HTMLElement) {
        writeCell(span, keep.text);
        span.focus();
        placeCaretAtEnd(span);
      }
    }
    return;
  }

  const rows = [data.header, ...data.body];
  table.querySelectorAll(".wsd-cm-cell").forEach((span) => {
    if (!(span instanceof HTMLElement)) return;
    const r = Number(span.dataset.row);
    const c = Number(span.dataset.col);
    const value = rows[r]?.[c] ?? "";
    if (span !== doc.activeElement && normalizeCellText(readCell(span)) !== value) {
      writeCell(span, value);
    }
    if (span.parentElement) alignCell(span.parentElement, data.aligns[c] ?? "none");
  });
}

// Write the cell's DOM text back into the Markdown source. Fired on every
// input (plus compositionend/focusout as backstops) so autosave always sees
// the current table; `editTable` no-ops when nothing actually changed.
function commitCell(view: EditorView, wrap: HTMLElement, span: HTMLElement) {
  const startLine = Number(wrap.dataset.startLine);
  const row = Number(span.dataset.row);
  const col = Number(span.dataset.col);
  if (!Number.isFinite(startLine)) return;
  editTable(view, startLine, (t) => setCell(t, row, col, readCell(span)));
}

// Focus a cell by table coordinates. Tab/Enter select its content
// (spreadsheet-style: the next keystroke overwrites); ↑/↓ just park the caret,
// because arrow keys are navigation and must never stage a cell for deletion.
// Retries a frame later in case the widget DOM was swapped rather than patched.
function focusCell(
  view: EditorView,
  startLine: number,
  row: number,
  col: number,
  mode: "select" | "caret" = "select",
) {
  const attempt = () => {
    const span = view.dom.querySelector(
      `.wsd-cm-tbl[data-start-line="${startLine}"] .wsd-cm-cell[data-row="${row}"][data-col="${col}"]`,
    );
    if (!(span instanceof HTMLElement)) return false;
    span.focus();
    if (mode === "select") selectAllOf(span);
    else placeCaretAtEnd(span);
    return true;
  };
  if (!attempt()) requestAnimationFrame(() => attempt());
}

/**
 * Put the caret in a table's cell — for a table just inserted, so it is a
 * table from the first frame rather than its pipes. The caller leaves the
 * editor's own selection outside the table (which is what renders it);
 * this then moves typing into the cell. `row` 0 is the header.
 */
export function focusTableCell(view: EditorView, startLine: number, row = 0, col = 0): void {
  requestAnimationFrame(() => focusCell(view, startLine, row, col, "caret"));
}

/**
 * Insert a line break at the caret, and carry the list marker down when the
 * line has one — the same courtesy the editor gives a list in the body, and
 * the reason writing a list in a cell is bearable at all.
 */
function breakCellLine(view: EditorView, wrap: HTMLElement, span: HTMLElement) {
  const sel = span.ownerDocument.defaultView?.getSelection();
  if (!sel || sel.rangeCount === 0) return;
  const range = sel.getRangeAt(0);
  range.deleteContents();

  // The text of the line the caret sits on, to see whether it is a list item.
  const before = readCell(span).slice(0, caretOffset(span, range));
  const line = before.slice(before.lastIndexOf("\n") + 1);
  const marker = /^(\s*)([-*+]|\d+[.)])\s+/.exec(line);

  const fragment = span.ownerDocument.createDocumentFragment();
  fragment.appendChild(span.ownerDocument.createElement("br"));
  if (marker) {
    const next = marker[2].match(/^\d/)
      ? `${marker[1]}${Number.parseInt(marker[2], 10) + 1}${marker[2].slice(-1)} `
      : `${marker[1]}${marker[2]} `;
    fragment.appendChild(span.ownerDocument.createTextNode(next));
  }
  // A break at the very end needs a second one, or the browser shows nothing
  // below it and the caret has nowhere to sit.
  const atEnd = caretOffset(span, range) >= readCell(span).length;
  if (atEnd && !marker) fragment.appendChild(span.ownerDocument.createElement("br"));

  const last = fragment.lastChild!;
  range.insertNode(fragment);
  range.setStartAfter(last);
  range.collapse(true);
  sel.removeAllRanges();
  sel.addRange(range);
  commitCell(view, wrap, span);
}

/** How many characters of the cell's text precede the caret. */
function caretOffset(span: HTMLElement, range: Range): number {
  const probe = range.cloneRange();
  probe.selectNodeContents(span);
  probe.setEnd(range.startContainer, range.startOffset);
  const fragment = probe.cloneContents();
  const holder = span.ownerDocument.createElement("span");
  holder.appendChild(fragment);
  return readCell(holder).length;
}

// Tab/Enter cell navigation, mirroring the source-mode keymap (table-edit.ts):
// next/prev wrap along rows, down goes straight down, and walking past the
// last row appends one.
function moveCell(
  view: EditorView,
  wrap: HTMLElement,
  span: HTMLElement,
  kind: "next" | "prev" | "down",
) {
  commitCell(view, wrap, span);
  const startLine = Number(wrap.dataset.startLine);
  const row = Number(span.dataset.row);
  const col = Number(span.dataset.col);
  const lines = linesOf(view.state.doc);
  const block = findTableBlock(lines, startLine - 1);
  if (!block) return;
  const table = parseTable(lines.slice(block.start, block.end + 1));
  const rowsBefore = table.body.length;
  const target = navigate(table, row, col, kind);
  if (table.body.length !== rowsBefore) {
    const out = formatTable(table).lines.join("\n");
    const from = view.state.doc.line(block.start + 1).from;
    const to = view.state.doc.line(block.end + 1).to;
    view.dispatch({ changes: { from, to, insert: out }, userEvent: "input.table" });
  }
  focusCell(view, startLine, target.row, target.col);
}

// --- Vertical motion in and out of the table ------------------------------------
//
// A rendered table is one block to the editor, so ↑/↓ used to enter it by
// revealing its pipes. Instead the widget claims that press (the `blockEntry`
// facet) and puts the cursor in the cell the caret was heading for — the top
// row coming down, the bottom row coming up, in the column nearest the caret's
// x. From there ↑/↓ walk the rows and step back out of the far side, so the
// table reads as part of the document's vertical flow rather than a trapdoor
// into source.

/** The cell whose box is nearest viewport x — the caret's column, kept. */
function cellNearestX(cells: HTMLElement[], x: number | null): HTMLElement {
  if (x == null) return cells[0];
  let best = cells[0];
  let bestDist = Infinity;
  for (const cell of cells) {
    const r = cell.getBoundingClientRect();
    const dist = x < r.left ? r.left - x : x > r.right ? x - r.right : 0;
    if (dist < bestDist) {
      bestDist = dist;
      best = cell;
    }
  }
  return best;
}

/**
 * Is the caret on the cell's first (or last) visual line? Cells soft-wrap, so
 * ↑/↓ has to move within a wrapped cell before it moves between rows. An empty
 * cell has no caret rect and counts as both edges.
 */
function caretAtCellEdge(span: HTMLElement, down: boolean): boolean {
  const sel = span.ownerDocument.defaultView?.getSelection();
  if (!sel || sel.rangeCount === 0) return true;
  const caret = sel.getRangeAt(0).getBoundingClientRect();
  if (caret.top === 0 && caret.bottom === 0) return true;
  const box = span.getBoundingClientRect();
  return down ? caret.bottom >= box.bottom - 2 : caret.top <= box.top + 2;
}

// Leave the table vertically: caret onto the line just past it, focus back to
// the editor. At the document's edge there's no such line, so the press is
// simply spent — the same no-op the editor gives at its top and bottom.
function exitTable(view: EditorView, wrap: HTMLElement, down: boolean): void {
  const startLine = Number(wrap.dataset.startLine);
  const block = findTableBlock(linesOf(view.state.doc), startLine - 1);
  if (!block) return;
  const doc = view.state.doc;
  // `block` is 0-based; the neighbouring lines are `block.end + 2` and
  // `block.start` in 1-based numbering.
  if (!down && block.start < 1) return;
  if (down && block.end + 2 > doc.lines) {
    // The table is the last thing in the note: leaving downwards means making
    // somewhere to leave to, the same blank line ↓ adds at the end of any
    // document (lib/markdown/line-motion.ts).
    const active = wrap.ownerDocument.activeElement;
    if (active instanceof HTMLElement) active.blur();
    view.dispatch({
      changes: { from: doc.length, insert: "\n" },
      selection: { anchor: doc.length + 1 },
      scrollIntoView: true,
      userEvent: "input",
    });
    view.focus();
    return;
  }
  const target = down ? doc.line(block.end + 2).from : doc.line(block.start).to;
  const active = wrap.ownerDocument.activeElement;
  if (active instanceof HTMLElement) active.blur();
  view.dispatch({
    selection: { anchor: target },
    scrollIntoView: true,
    userEvent: "select",
  });
  view.focus();
}

/** ↑/↓ from a cell: the same column one row over, or out of the table. */
function stepRow(
  view: EditorView,
  wrap: HTMLElement,
  span: HTMLElement,
  down: boolean,
): void {
  commitCell(view, wrap, span);
  const row = Number(span.dataset.row);
  const col = Number(span.dataset.col);
  const next = down ? row + 1 : row - 1;
  const rowCount = 1 + wrap.querySelectorAll("tbody tr").length;
  if (next < 0 || next >= rowCount) {
    exitTable(view, wrap, down);
    return;
  }
  focusCell(view, Number(wrap.dataset.startLine), next, col, "caret");
}

/** ↑/↓ into a table from the line above or below (the `blockEntry` handler). */
function enterTable(
  view: EditorView,
  line: number,
  forward: boolean,
  goalX: number | undefined,
): boolean {
  const block = findTableBlock(linesOf(view.state.doc), line - 1);
  if (!block) return false;
  const wrap = view.dom.querySelector(
    `.wsd-cm-tbl[data-start-line="${block.start + 1}"]`,
  );
  if (!(wrap instanceof HTMLElement)) return false;
  // Coming down, the header is the near edge; coming up, the last body row.
  const row = forward
    ? wrap.querySelector("thead tr")
    : (wrap.querySelector("tbody tr:last-child") ?? wrap.querySelector("thead tr"));
  const cells = Array.from(row?.querySelectorAll(".wsd-cm-cell") ?? []).filter(
    (el): el is HTMLElement => el instanceof HTMLElement,
  );
  if (cells.length === 0) return false;
  const x =
    goalX == null ? null : view.contentDOM.getBoundingClientRect().left + goalX;
  const target = cellNearestX(cells, x);
  target.focus();
  placeCaretAtEnd(target);
  return true;
}

// --- Row/column handle menus --------------------------------------------------

// The menus open from the handles and hand focus to their first item, so ↑/↓
// walk them; closing without picking anything puts the caret back in the cell
// the handle belongs to.
function openTableMenu(view: EditorView, anchor: HTMLElement, entries: MenuEntry[]) {
  const cell = anchor.parentElement?.querySelector(".wsd-cm-cell");
  openDomMenu({
    anchor,
    entries,
    scroller: view.scrollDOM,
    restoreFocus: () => {
      if (cell instanceof HTMLElement) cell.focus();
      else view.focus();
    },
  });
}

function openColumnMenu(view: EditorView, wrap: HTMLElement, anchor: HTMLElement, col: number) {
  const edit = (mutate: (t: Table) => boolean | void) =>
    editTable(view, Number(wrap.dataset.startLine), mutate);
  openTableMenu(view, anchor, [
    { label: "左に列を追加", run: () => edit((t) => insertColumn(t, col)) },
    { label: "右に列を追加", run: () => edit((t) => insertColumn(t, col + 1)) },
    "divider",
    // Same move the handle's drag does, for anyone not using a pointer.
    { label: "左へ移動", run: () => edit((t) => moveColumn(t, col, col - 1)) },
    { label: "右へ移動", run: () => edit((t) => moveColumn(t, col, col + 1)) },
    "divider",
    { label: "左揃え", run: () => edit((t) => setColumnAlign(t, col, "left")) },
    { label: "中央揃え", run: () => edit((t) => setColumnAlign(t, col, "center")) },
    { label: "右揃え", run: () => edit((t) => setColumnAlign(t, col, "right")) },
    "divider",
    { label: "列を削除", run: () => edit((t) => deleteColumn(t, col)) },
  ]);
}

function openRowMenu(view: EditorView, wrap: HTMLElement, anchor: HTMLElement, bodyRow: number) {
  const edit = (mutate: (t: Table) => boolean | void) =>
    editTable(view, Number(wrap.dataset.startLine), mutate);
  openTableMenu(view, anchor, [
    { label: "上に行を追加", run: () => edit((t) => insertRow(t, bodyRow)) },
    { label: "下に行を追加", run: () => edit((t) => insertRow(t, bodyRow + 1)) },
    "divider",
    { label: "上へ移動", run: () => edit((t) => moveRow(t, bodyRow, bodyRow - 1)) },
    { label: "下へ移動", run: () => edit((t) => moveRow(t, bodyRow, bodyRow + 1)) },
    "divider",
    { label: "行を削除", run: () => edit((t) => deleteRow(t, bodyRow)) },
  ]);
}

// --- Drag the handles to reorder ------------------------------------------------
//
// The ⋮ / ⋯ handles double as grips: press one and move, and a drop line tracks
// the pointer along the gaps between rows (or columns); release and the
// row/column lands there. A press that never travels far enough is still a
// click, so the menus keep working from the same handle.
//
// Only body rows drag — the header defines the columns, so it stays put — while
// a column drag carries its header text, alignment, and every cell with it.

const DRAG_THRESHOLD_PX = 4;

type DragKind = "row" | "col";

type DragState = {
  view: EditorView;
  wrap: HTMLElement;
  kind: DragKind;
  /** Index of the row/column being dragged. */
  from: number;
  startX: number;
  startY: number;
  /** Cleared until the pointer passes the threshold — before that it's a click. */
  active: boolean;
  /** Gap the pointer is over, counted in units passed (0 = before the first). */
  slot: number;
  stop: () => void;
};

let drag: DragState | null = null;
// A finished drag is followed by a click on the handle; this keeps that click
// from also opening the handle's menu.
let dragClickGuard = false;

/** The elements a drag measures against: header cells, or body rows. */
function dragUnits(wrap: HTMLElement, kind: DragKind): HTMLElement[] {
  return Array.from(
    wrap.querySelectorAll(kind === "col" ? "thead th" : "tbody tr"),
  ).filter((el): el is HTMLElement => el instanceof HTMLElement);
}

/** Which gap the pointer sits in — how many units it has passed the middle of. */
function slotAt(units: HTMLElement[], kind: DragKind, x: number, y: number): number {
  let slot = 0;
  for (const el of units) {
    const r = el.getBoundingClientRect();
    const mid = kind === "col" ? (r.left + r.right) / 2 : (r.top + r.bottom) / 2;
    if ((kind === "col" ? x : y) > mid) slot++;
  }
  return slot;
}

// Draw the drop line in the scroll container's coordinates (it's the
// positioned ancestor), so it stays put when a wide table is scrolled sideways.
function showDropLine(
  wrap: HTMLElement,
  kind: DragKind,
  units: HTMLElement[],
  slot: number,
) {
  const scroll = wrap.querySelector(".cm-lp-table");
  const table = scroll?.querySelector("table");
  const anchor = slot === 0 ? units[0] : units[slot - 1];
  if (!(scroll instanceof HTMLElement) || !(table instanceof HTMLElement) || !anchor) {
    return;
  }
  const existing = wrap.querySelector(".wsd-cm-drop");
  let bar: HTMLElement;
  if (existing instanceof HTMLElement) {
    bar = existing;
  } else {
    bar = document.createElement("div");
    bar.contentEditable = "false";
    scroll.appendChild(bar);
  }
  bar.className = `wsd-cm-drop wsd-cm-drop-${kind}`;
  const a = anchor.getBoundingClientRect();
  const s = scroll.getBoundingClientRect();
  if (kind === "col") {
    const edge = slot === 0 ? a.left : a.right;
    bar.style.cssText = `left:${edge - s.left + scroll.scrollLeft}px;top:0;height:${table.offsetHeight}px`;
  } else {
    const edge = slot === 0 ? a.top : a.bottom;
    bar.style.cssText = `top:${edge - s.top + scroll.scrollTop}px;left:0;width:${table.offsetWidth}px`;
  }
}

/** Dim the row/column being dragged so it reads as lifted out of the table. */
function markDragged(wrap: HTMLElement, kind: DragKind, index: number, on: boolean) {
  if (kind === "row") {
    dragUnits(wrap, "row")[index]?.classList.toggle("wsd-cm-drag-src", on);
    return;
  }
  for (const tr of wrap.querySelectorAll("tr")) {
    tr.children[index]?.classList.toggle("wsd-cm-drag-src", on);
  }
}

function endDrag(commit: boolean) {
  const d = drag;
  drag = null;
  if (!d) return;
  d.stop();
  d.wrap.querySelector(".wsd-cm-drop")?.remove();
  d.wrap.classList.remove("wsd-cm-tbl-dragging");
  markDragged(d.wrap, d.kind, d.from, false);
  if (!d.active) return;
  // Swallow the click this release is about to produce, then forget the guard
  // (the timer runs after the click, which is dispatched with the release).
  dragClickGuard = true;
  setTimeout(() => {
    dragClickGuard = false;
  }, 0);
  if (!commit) return;
  // The slot is an insertion gap; the move index is where the unit lands once
  // it has been lifted out, which is one lower for a forward move.
  const dest = d.slot > d.from ? d.slot - 1 : d.slot;
  editTable(d.view, Number(d.wrap.dataset.startLine), (t) =>
    d.kind === "col" ? moveColumn(t, d.from, dest) : moveRow(t, d.from, dest),
  );
}

function startDrag(
  view: EditorView,
  wrap: HTMLElement,
  handle: HTMLElement,
  e: PointerEvent,
) {
  const kind: DragKind = handle.classList.contains("wsd-cm-handle-col") ? "col" : "row";
  const from = Number(kind === "col" ? handle.dataset.col : handle.dataset.bodyRow);
  if (!Number.isFinite(from)) return;

  const onMove = (ev: PointerEvent) => {
    const d = drag;
    if (!d) return;
    if (!d.active) {
      if (
        Math.abs(ev.clientX - d.startX) < DRAG_THRESHOLD_PX &&
        Math.abs(ev.clientY - d.startY) < DRAG_THRESHOLD_PX
      ) {
        return;
      }
      d.active = true;
      closeDomMenu();
      d.wrap.classList.add("wsd-cm-tbl-dragging");
      markDragged(d.wrap, d.kind, d.from, true);
    }
    const units = dragUnits(d.wrap, d.kind);
    d.slot = slotAt(units, d.kind, ev.clientX, ev.clientY);
    showDropLine(d.wrap, d.kind, units, d.slot);
    ev.preventDefault();
  };
  const onUp = () => endDrag(true);
  const onCancel = () => endDrag(false);
  const onKey = (ev: KeyboardEvent) => {
    if (ev.key === "Escape") endDrag(false);
  };

  drag = {
    view,
    wrap,
    kind,
    from,
    startX: e.clientX,
    startY: e.clientY,
    active: false,
    slot: from,
    stop: () => {
      document.removeEventListener("pointermove", onMove, true);
      document.removeEventListener("pointerup", onUp, true);
      document.removeEventListener("pointercancel", onCancel, true);
      document.removeEventListener("keydown", onKey, true);
    },
  };
  document.addEventListener("pointermove", onMove, true);
  document.addEventListener("pointerup", onUp, true);
  document.addEventListener("pointercancel", onCancel, true);
  document.addEventListener("keydown", onKey, true);
}

// --- Widget --------------------------------------------------------------------

function cellFromEvent(e: Event): HTMLElement | null {
  const t = e.target;
  if (!(t instanceof Element)) return null;
  const span = t.closest(".wsd-cm-cell");
  return span instanceof HTMLElement ? span : null;
}

// All cell/button events are delegated from the wrap so they survive in-place
// DOM patches, and they read row/col/startLine from data attributes at event
// time (never from closures, which would go stale as the table moves or
// reshapes).
function attachHandlers(wrap: HTMLElement, view: EditorView) {
  const startLineOf = () => Number(wrap.dataset.startLine);

  wrap.addEventListener("input", (e) => {
    const span = cellFromEvent(e);
    if (!span || (e as InputEvent).isComposing) return;
    commitCell(view, wrap, span);
  });
  wrap.addEventListener("compositionend", (e) => {
    const span = cellFromEvent(e);
    if (span) commitCell(view, wrap, span);
  });
  wrap.addEventListener("focusout", (e) => {
    const span = cellFromEvent(e);
    if (!span) return;
    commitCell(view, wrap, span);
    // Typing is over: draw its inline code again.
    const source = normalizeCellText(readCell(span));
    if (cellHasCode(source)) {
      span.dataset.src = source;
      renderCell(span, source);
    }
  });
  // Into a drawn cell: back to its text, once the browser has put the caret
  // where the click (or Tab) asked — read from the drawing, then carried over.
  wrap.addEventListener("focusin", (e) => {
    const span = cellFromEvent(e);
    if (!span || span.dataset.rendered !== "1") return;
    requestAnimationFrame(() => {
      if (span.ownerDocument.activeElement === span) unrenderCell(span);
    });
  });

  wrap.addEventListener("keydown", (e) => {
    const span = cellFromEvent(e);
    if (!span || e.isComposing) return;
    if (e.key === "Tab") {
      e.preventDefault();
      e.stopPropagation();
      moveCell(view, wrap, span, e.shiftKey ? "prev" : "next");
    } else if (e.key === "Enter") {
      e.preventDefault();
      e.stopPropagation();
      // Shift+Enter breaks the line *inside* the cell — how a list is written
      // in one (the break is carried as `<br>`, see table-cell.ts). Plain Enter
      // leaves for the row below, which is the commoner move on a keyboard;
      // on a touch device it breaks instead, there being no Shift to hold.
      const action = cellEnterAction({ shiftKey: e.shiftKey, touch: touchPointer() });
      if (action === "break") breakCellLine(view, wrap, span);
      else moveCell(view, wrap, span, "down");
    } else if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      const down = e.key === "ArrowDown";
      // Inside a wrapped cell the browser's own line motion comes first; only
      // at the cell's edge does the press move between rows.
      if (!caretAtCellEdge(span, down)) return;
      e.preventDefault();
      e.stopPropagation();
      stepRow(view, wrap, span, down);
    } else if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      commitCell(view, wrap, span);
      span.blur();
      view.focus();
    } else if ((e.metaKey || e.ctrlKey) && (e.key === "a" || e.key === "A")) {
      // Browsers extend "select all" to the outermost editing host (the whole
      // CM document, since the cell is a nested contentEditable inside CM's
      // content DOM) — and the next keystroke would then replace the entire
      // note. Scope it to the cell.
      e.preventDefault();
      e.stopPropagation();
      selectAllOf(span);
    }
  });

  // Keep clicks on the control buttons from blurring a focused cell (the
  // commit is driven by input events, not blur).
  wrap.addEventListener("mousedown", (e) => {
    const t = e.target;
    if (t instanceof Element && t.closest("button")) e.preventDefault();
  });

  wrap.addEventListener("pointerdown", (e) => {
    if (e.button !== 0) return;
    const t = e.target;
    if (!(t instanceof Element)) return;
    const handle = t.closest(".wsd-cm-handle");
    if (handle instanceof HTMLElement) startDrag(view, wrap, handle, e);
  });

  wrap.addEventListener("click", (e) => {
    const t = e.target;
    if (!(t instanceof Element)) return;
    // The click that ends a drag isn't a click on the handle.
    if (dragClickGuard) {
      e.preventDefault();
      e.stopPropagation();
      return;
    }
    const btn = t.closest("button");
    if (btn instanceof HTMLElement) {
      e.preventDefault();
      e.stopPropagation();
      if (btn.classList.contains("wsd-cm-bar-col")) {
        editTable(view, startLineOf(), (tb) => insertColumn(tb, tb.colCount));
      } else if (btn.classList.contains("wsd-cm-bar-row")) {
        editTable(view, startLineOf(), (tb) => insertRow(tb, tb.body.length));
      } else if (btn.classList.contains("wsd-cm-handle-col")) {
        openColumnMenu(view, wrap, btn, Number(btn.dataset.col));
      } else if (btn.classList.contains("wsd-cm-handle-row")) {
        openRowMenu(view, wrap, btn, Number(btn.dataset.bodyRow));
      } else if (btn.classList.contains("wsd-cm-src")) {
        revealSource(view, startLineOf());
      }
      return;
    }
    // A click on the cell's padding (outside the editable span) still starts
    // editing that cell.
    const cell = t.closest("th, td");
    if (cell && !t.closest(".wsd-cm-cell")) {
      const span = cell.querySelector(".wsd-cm-cell");
      if (span instanceof HTMLElement) {
        span.focus();
        placeCaretAtEnd(span);
      }
    }
  });
}

function plusButton(kind: "row" | "column"): HTMLButtonElement {
  const btn = document.createElement("button");
  btn.type = "button";
  btn.tabIndex = -1;
  btn.className = `wsd-cm-bar wsd-cm-bar-${kind === "row" ? "row" : "col"}`;
  btn.title = kind === "row" ? "下に行を追加" : "右に列を追加";
  btn.setAttribute("aria-label", btn.title);
  btn.textContent = "+";
  return btn;
}

class TableWidget extends WidgetType {
  constructor(readonly data: TableData) {
    super();
  }

  eq(other: TableWidget): boolean {
    return keyOf(this.data) === keyOf(other.data);
  }

  toDOM(view: EditorView): HTMLElement {
    // Reuse the existing `.cm-lp` / `.cm-lp-table` styling (globals.css).
    const wrap = document.createElement("div");
    wrap.className = "cm-lp wsd-cm-tbl";
    // The wrap sits inside CM's contenteditable content DOM; without this
    // boundary the cell spans are NOT isolated editing hosts, so select-all /
    // typing in a cell leaks out and edits the whole document.
    wrap.contentEditable = "false";
    wrap.dataset.startLine = String(this.data.startLine);

    const row = document.createElement("div");
    row.className = "wsd-cm-tbl-row";
    const scroll = document.createElement("div");
    scroll.className = "cm-lp-table";
    scroll.appendChild(buildTableEl(this.data));
    row.appendChild(scroll);
    row.appendChild(plusButton("column"));
    wrap.appendChild(row);
    wrap.appendChild(plusButton("row"));

    const src = document.createElement("button");
    src.type = "button";
    src.tabIndex = -1;
    src.className = "wsd-cm-src";
    src.title = "Markdownソースを編集";
    src.setAttribute("aria-label", "Markdownソースを編集");
    src.textContent = "‹›";
    wrap.appendChild(src);

    attachHandlers(wrap, view);
    return wrap;
  }

  // Patch the existing DOM instead of rebuilding it, so a commit fired from a
  // focused cell doesn't destroy that cell (and the focus/caret in it).
  updateDOM(dom: HTMLElement): boolean {
    if (!dom.classList?.contains("wsd-cm-tbl")) return false;
    syncTable(dom, this.data);
    return true;
  }

  // Let events reach the cells/buttons instead of being handled (or having
  // in-widget selection changes synced) by the editor.
  ignoreEvent(): boolean {
    return true;
  }
}

// While a table's raw source is revealed (caret inside), its rows must not
// soft-wrap — a wrapped pipe row is unreadable. The line class turns wrapping
// off (white-space: pre) so the editor scrolls horizontally instead.
const SRC_LINE = Decoration.line({ class: "cm-table-src" });

export function buildDecorations(state: EditorState): DecorationSet {
  if (state.readOnly) return Decoration.none;
  const lines = linesOf(state.doc);
  const ranges = state.selection.ranges;
  const builder = new RangeSetBuilder<Decoration>();

  // Lines inside fenced code are never table rows — a table example in a
  // code block must stay source (and must not fight the fence widget, which
  // replaces the same range).
  const fenced = new Set<number>();
  for (const b of fenceBlocks(lines)) {
    if (b.type === "code") for (let n = b.start; n <= b.end; n++) fenced.add(n);
  }

  let i = 0;
  while (i < lines.length) {
    const isTableStart =
      !fenced.has(i) &&
      lines[i].includes("|") &&
      i + 1 < lines.length &&
      isDelimiterRow(lines[i + 1]);
    const block = isTableStart ? findTableBlock(lines, i) : null;
    if (block && block.start === i) {
      const fromLine = state.doc.line(block.start + 1);
      const toLine = state.doc.line(block.end + 1);
      const cursorInside = ranges.some(
        (r) => r.from <= toLine.to && r.to >= fromLine.from,
      );
      if (cursorInside) {
        // Source revealed for editing: overflow-x scroll, don't wrap.
        for (let n = block.start; n <= block.end; n++) {
          const ln = state.doc.line(n + 1);
          builder.add(ln.from, ln.from, SRC_LINE);
        }
      }
      if (!cursorInside) {
        const parsed = parseTable(lines.slice(block.start, block.end + 1));
        builder.add(
          fromLine.from,
          toLine.to,
          Decoration.replace({
            widget: new TableWidget({
              header: parsed.header,
              body: parsed.body,
              aligns: parsed.aligns,
              startLine: block.start + 1,
            }),
            block: true,
          }),
        );
      }
      i = block.end + 1;
      continue;
    }
    i++;
  }
  return builder.finish();
}

// Block widgets must be provided from the state, not a view plugin.
const tableField = StateField.define<DecorationSet>({
  create(state) {
    return buildDecorations(state);
  },
  update(deco, tr) {
    if (tr.docChanged || tr.selection) return buildDecorations(tr.state);
    return deco;
  },
  provide: (field) => EditorView.decorations.from(field),
});

export function tableWidgets(): Extension {
  return [
    tableField,
    // Atomic for horizontal moves / clicks (the caret doesn't fall into raw
    // source); vertical (↑/↓) motion enters the rendered table's cells, via the
    // entry hook the line-motion keymap consults (lib/markdown/line-motion.ts).
    EditorView.atomicRanges.of((view) => view.state.field(tableField)),
    blockEntry.of(enterTable),
  ];
}
