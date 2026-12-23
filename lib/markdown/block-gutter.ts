// Notion-style block gutter for the editor. Each top-level block gets a handle
// in the left gutter: a "+" to insert a block below and a "⠿" grip to drag the
// block to a new position. Reordering rewrites the Markdown source (reusing
// blocks.ts), so this works on the plain-text CodeMirror doc without a block
// model — the block ranges come from `topLevelBlocks`.

import { startCompletion } from "@codemirror/autocomplete";
import { foldable, foldedRanges, foldEffect, unfoldEffect } from "@codemirror/language";
import {
  Facet,
  type EditorState,
  type Extension,
  Prec,
  RangeSetBuilder,
  StateEffect,
  StateField,
  type Text,
} from "@codemirror/state";
import {
  type Command,
  Decoration,
  type DecorationSet,
  EditorView,
  gutter,
  GutterMarker,
  keymap,
  layer,
  RectangleMarker,
  ViewPlugin,
} from "@codemirror/view";

import {
  type BlockType,
  type LineRange,
  blockAtLine,
  deleteBlock,
  deleteRange,
  duplicateBlock,
  duplicateRange,
  locateLines,
  moveBlock,
  moveBlockByLine,
  topLevelBlocks,
  transformBlock,
  transformRange,
} from "@/lib/markdown/blocks";
import { type MenuEntry, openDomMenu } from "@/lib/markdown/dom-menu";
import { BLOCK_ID_RE, newBlockId } from "@/lib/markdown/block-refs";

// The block (its header line) currently being dragged; module scope is fine —
// a drag is a single global gesture and at most one editor is mounted.
let draggedLine: number | null = null;
// When the dragged handle is part of a selection of blocks, the whole
// selection moves (#883).
let draggedRange: LineRange | null = null;

// --- Selecting several blocks (#883) ------------------------------------------
//
// Shift+click on a block's handle selects every block from the caret's block
// (or the selection's first block) to that one. The selection is moved,
// duplicated, deleted or turned into another type as one edit — one Undo — and
// clears itself when the caret moves or the text is edited.

type BlockSel = { anchor: number; range: LineRange };
const setBlockSel = StateEffect.define<BlockSel | null>();
const blockSelField = StateField.define<BlockSel | null>({
  create: () => null,
  update(value, tr) {
    for (const e of tr.effects) if (e.is(setBlockSel)) return e.value;
    if (tr.docChanged || tr.selection) return null;
    return value;
  },
});

const blockSelDecorations = EditorView.decorations.compute(["doc", blockSelField], (state): DecorationSet => {
  const sel = state.field(blockSelField);
  if (!sel) return Decoration.none;
  return blockLineDecorations(state, sel.range.start, sel.range.end, (first, last) => {
    let cls = "cm-block-selected";
    if (first) cls += " cm-block-selected-first";
    if (last) cls += " cm-block-selected-last";
    return cls;
  });
});

/** The blocks from `a`'s block to `b`'s block, whichever comes first. */
function rangeBetween(state: EditorState, a: number, b: number): LineRange | null {
  const x = blockAt(state, a);
  const y = blockAt(state, b);
  if (!x || !y) return null;
  return { start: Math.min(x.start, y.start), end: Math.max(x.end, y.end) };
}

function selectBlocksTo(view: EditorView, line: number) {
  const cur = view.state.field(blockSelField, false) ?? null;
  const anchor = cur?.anchor ?? activeBlockStart(view.state) ?? line;
  const range = rangeBetween(view.state, anchor, line);
  // Back to the editor, so Backspace, ⌘D and Escape act on the selection
  // rather than on the handle that was clicked.
  view.focus();
  if (range) view.dispatch({ effects: setBlockSel.of({ anchor, range }) });
}

/** Replace the text with `next` as one change and select `range` in it. */
function applyRangeEdit(view: EditorView, next: string, range: LineRange | null, caretLine?: number) {
  const doc = view.state.doc.toString();
  let start = 0;
  while (start < doc.length && start < next.length && doc[start] === next[start]) start++;
  let endA = doc.length;
  let endB = next.length;
  while (endA > start && endB > start && doc[endA - 1] === next[endB - 1]) {
    endA--;
    endB--;
  }
  const lines = next.split("\n");
  const line = Math.min(Math.max(caretLine ?? range?.start ?? 1, 1), lines.length);
  let pos = 0;
  for (let i = 0; i < line - 1; i++) pos += lines[i].length + 1;
  view.dispatch({
    changes: { from: start, to: endA, insert: next.slice(start, endB) },
    selection: { anchor: pos },
    effects: setBlockSel.of(range ? { anchor: range.start, range } : null),
    scrollIntoView: true,
    userEvent: "input.block",
  });
  view.focus();
}

function deleteSelected(view: EditorView): boolean {
  const sel = view.state.field(blockSelField, false);
  if (!sel) return false;
  const r = deleteRange(view.state.doc.toString(), sel.range);
  if (r) applyRangeEdit(view, r.text, null, r.cursorLine);
  return true;
}

function duplicateSelected(view: EditorView): boolean {
  const sel = view.state.field(blockSelField, false);
  if (!sel) return false;
  const r = duplicateRange(view.state.doc.toString(), sel.range);
  if (r) applyRangeEdit(view, r.text, r.copy);
  return true;
}

function openRangeMenu(view: EditorView, sel: BlockSel, anchor: HTMLElement) {
  const count = topLevelBlocks(view.state.doc.toString()).filter(
    (b) => b.start >= sel.range.start && b.end <= sel.range.end && view.state.doc.line(b.start).text.trim() !== "",
  ).length;
  const entries: MenuEntry[] = [{ section: `${count} 個のブロック` }];
  const turn = (label: string, type: BlockType) =>
    entries.push({
      label,
      run: () => {
        const next = transformRange(view.state.doc.toString(), sel.range, type);
        if (next != null) applyRangeEdit(view, next, sel.range);
      },
    });
  turn("テキスト", "text");
  turn("見出し 1", "h1");
  turn("見出し 2", "h2");
  turn("見出し 3", "h3");
  turn("箇条書き", "bullet");
  turn("番号付き", "ordered");
  turn("引用", "quote");
  turn("ToDo", "todo");
  entries.push("divider");
  entries.push({ label: "複製", run: () => void duplicateSelected(view) });
  entries.push({ label: "削除", run: () => void deleteSelected(view) });
  openDomMenu({
    anchor,
    entries,
    placement: "right",
    scroller: view.scrollDOM,
    restoreFocus: () => view.focus(),
  });
}

const blockSelKeymap = Prec.highest(
  keymap.of([
    { key: "Backspace", run: deleteSelected },
    { key: "Delete", run: deleteSelected },
    { key: "Mod-d", run: duplicateSelected },
    {
      key: "Escape",
      run: (view) => {
        if (!view.state.field(blockSelField, false)) return false;
        view.dispatch({ effects: setBlockSel.of(null) });
        return true;
      },
    },
  ]),
);

// Block segmentation cached per doc — the pointer handlers below run on every
// mousemove/dragover, and re-stringifying + re-splitting the whole doc each
// time gets expensive on large notes. One editor at a time, so module scope.
let cachedDoc: Text | null = null;
let cachedBlocks: LineRange[] = [];
function blocksOf(state: EditorState): LineRange[] {
  if (state.doc !== cachedDoc) {
    cachedDoc = state.doc;
    cachedBlocks = topLevelBlocks(state.doc.toString());
  }
  return cachedBlocks;
}
function blockAt(state: EditorState, line: number): LineRange | null {
  for (const b of blocksOf(state)) {
    if (line >= b.start && line <= b.end) return b;
  }
  return null;
}

type Drop = { start: number; end: number; place: "before" | "after" };
const setDrop = StateEffect.define<Drop | null>();

// The drop target: highlight the whole target block plus a bar on the side the
// dragged block will land. Cleared when the drag ends.
const dropField = StateField.define<Drop | null>({
  create: () => null,
  update(value, tr) {
    let next = value;
    for (const e of tr.effects) if (e.is(setDrop)) next = e.value;
    return next;
  },
});

function blockLineDecorations(
  state: EditorState,
  start: number,
  end: number,
  classes: (first: boolean, last: boolean) => string,
): DecorationSet {
  const lo = Math.min(Math.max(start, 1), state.doc.lines);
  const hi = Math.min(Math.max(end, 1), state.doc.lines);
  const deco = [];
  for (let n = lo; n <= hi; n++) {
    const cls = classes(n === lo, n === hi);
    deco.push(Decoration.line({ class: cls }).range(state.doc.line(n).from));
  }
  return Decoration.set(deco);
}

// "doc" is a dependency: facet computes only re-run when a dependency changes,
// so without it an edit would leave stale line decorations pointing at
// positions from the previous doc.
const dropDecorations = EditorView.decorations.compute(["doc", dropField], (state): DecorationSet => {
  const drop = state.field(dropField);
  if (!drop) return Decoration.none;
  return blockLineDecorations(state, drop.start, drop.end, (first, last) => {
    let cls = "cm-block-drop";
    if (drop.place === "before" && first) cls += " cm-block-drop-before";
    if (drop.place === "after" && last) cls += " cm-block-drop-after";
    return cls;
  });
});

// The block under the pointer (its header line), for hover highlighting.
const setHover = StateEffect.define<number | null>();
const hoverField = StateField.define<number | null>({
  create: () => null,
  update(value, tr) {
    let next = value;
    for (const e of tr.effects) if (e.is(setHover)) next = e.value;
    return next;
  },
});

// The block the caret is in — the "active" block. Handles and the highlight box
// follow it, so the affordance sits on the block you're editing rather than on
// every block or wherever the mouse happens to be.
function activeBlockStart(state: EditorState): number | null {
  const line = state.doc.lineAt(state.selection.main.head).number;
  return blockAt(state, line)?.start ?? null;
}

/**
 * The text column, in client coordinates: where a line of text may start and
 * where it must stop.
 *
 * Deliberately the same arithmetic CodeMirror uses for a selection rectangle
 * (`rectanglesForRange` in @codemirror/view): the content box, less a line's
 * own padding. Taking the measure from the same place means the block
 * highlight and a selection over the same block land on exactly the same
 * edges — which is why the note's side padding sits on `.cm-line` rather than
 * on `.cm-content` (see --wsd-cm-line-pad-left in globals.css).
 */
function textColumn(view: EditorView): { left: number; right: number } {
  const box = view.contentDOM.getBoundingClientRect();
  // Not a code-fence line: those pad further in, to sit inside their box.
  const line = view.contentDOM.querySelector(".cm-line:not(.cm-fence-src)");
  const cs = getComputedStyle(line ?? view.contentDOM);
  return {
    left: box.left + (parseFloat(cs.paddingLeft) || 0),
    right: box.right - (parseFloat(cs.paddingRight) || 0),
  };
}

/** The padding `side` of the line at `pos`, if that line carries `cls`; else 0. */
function fencePadding(
  view: EditorView,
  pos: number,
  cls: string,
  side: "paddingTop" | "paddingBottom",
): number {
  let node: Node | null = view.domAtPos(pos).node;
  while (node && !(node instanceof HTMLElement && node.classList.contains("cm-line"))) {
    if (node === view.contentDOM) return 0;
    node = node.parentNode;
  }
  if (!(node instanceof HTMLElement) || !node.classList.contains(cls)) return 0;
  return parseFloat(getComputedStyle(node)[side]) || 0;
}

// A highlight rectangle for one block: the full width of the text column, the
// same for every block, with only its height telling the blocks apart.
//
// It used to hug each block's rendered text instead. That read as noise rather
// than structure — the highlight was a different width on every block (183px
// on a heading, 56px on a short line, 12px on a blank one), and a soft-wrapped
// paragraph got the width of its *last* visual row, so the longest block in a
// note could draw the narrowest box. A block is a full-width thing in the
// rendered note, and the highlight that marks one now says so.
//
// Same mechanism as drawSelection: a positioned layer under the text.
function blockBox(view: EditorView, startLine: number, cls: string): RectangleMarker | null {
  const b = blockAt(view.state, startLine);
  if (!b) return null;
  const doc = view.state.doc;
  const first = doc.line(Math.min(b.start, doc.lines));
  const last = doc.line(Math.min(b.end, doc.lines));

  // Vertical bounds from the layout blocks (also correct for lines a block
  // widget replaced); documentTop converts document space → client space.
  let top = view.documentTop + view.lineBlockAt(first.from).top;
  let bottom = view.documentTop + view.lineBlockAt(last.to).bottom;
  // A code fence open for editing draws its box inside its marker lines'
  // outer padding (`.cm-fence-open` / `.cm-fence-close` in globals.css), the
  // same box the rendered block has. The highlight takes the box's edges
  // rather than the lines', or it would show as a second, larger frame
  // around the code.
  top += fencePadding(view, first.from, "cm-fence-open", "paddingTop");
  bottom -= fencePadding(view, last.from, "cm-fence-close", "paddingBottom");

  const { left, right } = textColumn(view);

  // Layer coordinates: client coords minus the scroll-compensated base (the
  // same transform RectangleMarker.forRange applies internally).
  const rect = view.scrollDOM.getBoundingClientRect();
  const baseLeft = rect.left - view.scrollDOM.scrollLeft * view.scaleX;
  const baseTop = rect.top - view.scrollDOM.scrollTop * view.scaleY;
  // Exactly the block's own bounds, with nothing added for air. Lines in an
  // editor are contiguous — one line box ends where the next begins — so there
  // is no air to take: every pixel of outset here is drawn over the block
  // above and the block below, which is what made the highlight look like it
  // was leaking into its neighbours. The leading inside a line's own box is
  // already the space around the text.
  return new RectangleMarker(
    cls,
    left - baseLeft,
    top - baseTop,
    Math.max(0, right - left),
    Math.max(0, bottom - top),
  );
}

// Draw the highlight for the active block (always) and, when different, the
// hovered block — so hovering a block still previews it before you reach for
// its handle.
function blockBoxMarkers(view: EditorView): RectangleMarker[] {
  const active = activeBlockStart(view.state);
  const hovered = view.state.field(hoverField, false) ?? null;
  const markers: RectangleMarker[] = [];
  // A selection of blocks (#883): one box over all of them, in the same
  // column as the hover box.
  const sel = view.state.field(blockSelField, false) ?? null;
  if (sel) {
    const top = blockBox(view, sel.range.start, "cm-block-selected-box");
    const bottom = blockBox(view, blockAt(view.state, sel.range.end)?.start ?? sel.range.end, "x");
    if (top && bottom) {
      markers.push(
        new RectangleMarker(
          "cm-block-selected-box",
          top.left,
          top.top,
          top.width,
          bottom.top + (bottom.height ?? 0) - top.top,
        ),
      );
    }
  }
  if (active != null) {
    const m = blockBox(view, active, "cm-block-active-box");
    if (m) markers.push(m);
  }
  if (hovered != null && hovered !== active) {
    const m = blockBox(view, hovered, "cm-block-hover-box");
    if (m) markers.push(m);
  }
  return markers;
}

const hoverLayer = layer({
  above: false,
  class: "cm-block-hover-layer",
  markers: blockBoxMarkers,
  update: (u) =>
    u.docChanged ||
    u.selectionSet ||
    u.viewportChanged ||
    u.geometryChanged ||
    u.transactions.some((tr) => tr.effects.some((e) => e.is(setHover) || e.is(setBlockSel))),
});

// Build a drag image so the whole block visually follows the cursor while it's
// dragged from the gutter grip — instead of the browser's default (the tiny
// grip button). It's a lightweight box carrying the block's source text sized to
// the content column; the browser snapshots it synchronously on dragstart, so
// the caller removes the node right after.
function buildBlockDragImage(
  view: EditorView,
  startLine: number,
  range: LineRange | null = null,
): HTMLElement | null {
  const block = range ?? blockAtLine(view.state.doc.toString(), startLine);
  if (!block) return null;
  const doc = view.state.doc;
  const from = doc.line(Math.min(block.start, doc.lines)).from;
  const to = doc.line(Math.min(block.end, doc.lines)).to;

  const ghost = document.createElement("div");
  ghost.className = "cm-block-drag-image";
  ghost.textContent = doc.sliceString(from, to);

  const cs = getComputedStyle(view.contentDOM);
  ghost.style.fontFamily = cs.fontFamily;
  ghost.style.fontSize = cs.fontSize;
  ghost.style.lineHeight = cs.lineHeight;
  ghost.style.width = `${Math.round(view.contentDOM.getBoundingClientRect().width)}px`;

  document.body.appendChild(ghost);

  // A block taller than the drag image's cap (max-height in globals.css) would
  // otherwise be clipped by `overflow: hidden` with a hard edge that slices the
  // last line mid-glyph. Fade the bottom instead so the preview reads as
  // "there's more below" rather than looking broken. Only when it overflows —
  // a short block keeps its clean bottom edge.
  if (ghost.scrollHeight > ghost.clientHeight + 1) {
    const fade = document.createElement("div");
    fade.className = "cm-block-drag-fade";
    ghost.appendChild(fade);
  }
  return ghost;
}

// Insert an empty block below and open the "/" block menu there, so "+" is a
// one-click "add a block" like Notion. The typed "/" drives the existing slash
// autocomplete (markdown-editor.tsx); dismissing leaves a stray "/" to delete.
function insertBlockBelow(view: EditorView, startLine: number) {
  const block = blockAtLine(view.state.doc.toString(), startLine);
  if (!block) return;
  const endLine = view.state.doc.line(Math.min(block.end, view.state.doc.lines));
  const at = endLine.to;
  // A blank-edged block (`---`) already ends in its separator line — one more
  // newline is enough to open a fresh block below it.
  const insert = endLine.text.trim() === "" ? "\n/" : "\n\n/";
  view.dispatch({
    changes: { from: at, insert },
    selection: { anchor: at + insert.length },
    scrollIntoView: true,
  });
  view.focus();
  startCompletion(view);
}

// Alt+Shift+↑/↓: move the caret's block up/down, keeping the caret on it.
function moveBlockCommand(dir: "up" | "down"): Command {
  return (view) => {
    const { state } = view;
    if (state.selection.ranges.length !== 1) return false;
    const head = state.selection.main.head;
    const line = state.doc.lineAt(head);
    const col = head - line.from;
    const res = moveBlockByLine(state.doc.toString(), line.number, dir);
    if (!res) return false;
    const outLines = res.text.split("\n");
    const target = Math.min(Math.max(res.cursorLine, 1), outLines.length);
    let pos = 0;
    for (let i = 0; i < target - 1; i++) pos += outLines[i].length + 1;
    pos += Math.min(col, outLines[target - 1]?.length ?? 0);
    view.dispatch({
      changes: { from: 0, to: state.doc.length, insert: res.text },
      selection: { anchor: pos },
      scrollIntoView: true,
      userEvent: "move.block",
    });
    return true;
  };
}

const blockMoveKeymap = Prec.high(
  keymap.of([
    { key: "Alt-Shift-ArrowUp", run: moveBlockCommand("up") },
    { key: "Alt-Shift-ArrowDown", run: moveBlockCommand("down") },
  ]),
);

// Resolve the drop target position under the pointer. `posAtCoords` returns
// null when the pointer is over the gutter — i.e. hovering another block's
// handle — so fall back to the nearest position by y. This folds the handles
// into the drop hit area, so you can drop one handle straight onto another to
// swap the two blocks.
function dropTargetPos(view: EditorView, x: number, y: number): number {
  return view.posAtCoords({ x, y }) ?? view.posAtCoords({ x, y }, false);
}

// The block under the pointer plus which side of it the drag should land on.
// The side comes from the pointer's position against the block's *on-screen*
// vertical midpoint — not its middle line — so a one-line block accepts drops
// on either side (line-number midpoints made "after" unreachable there, which
// meant a block could never be dropped below a one-line last block).
function dropAt(view: EditorView, x: number, y: number): Drop | null {
  const pos = dropTargetPos(view, x, y);
  const lineNo = view.state.doc.lineAt(pos).number;
  const block = blockAt(view.state, lineNo);
  if (!block) return null;
  const doc = view.state.doc;
  const top = view.lineBlockAt(doc.line(block.start).from).top;
  const bottom = view.lineBlockAt(doc.line(block.end).to).bottom;
  const mid = view.documentTop + (top + bottom) / 2;
  return {
    start: block.start,
    end: block.end,
    place: y <= mid ? "before" : "after",
  };
}

// Drop the dragged block before/after the block under the pointer.
function performDrop(view: EditorView, clientX: number, clientY: number) {
  if (draggedLine == null) return;
  const text = view.state.doc.toString();
  const from = draggedRange ?? blockAtLine(text, draggedLine);
  const drop = dropAt(view, clientX, clientY);
  if (!from || !drop || from.start === drop.start) return;
  if (draggedRange) {
    // Dropped on itself: nothing to do.
    if (drop.start >= from.start && drop.end <= from.end) return;
    const next = moveBlock(text, from, { start: drop.start, end: drop.end }, drop.place);
    if (next == null || next === text) return;
    const moved = text.split("\n").slice(from.start - 1, from.end);
    const near = drop.place === "before" ? drop.start : drop.end + 1;
    applyRangeEdit(view, next, locateLines(next, moved, near));
    return;
  }
  const next = moveBlock(
    text,
    from,
    { start: drop.start, end: drop.end },
    drop.place,
  );
  if (next != null && next !== text) {
    view.dispatch({
      changes: { from: 0, to: text.length, insert: next },
      userEvent: "move.block",
    });
  }
}

// Replace the whole doc with `text` and drop the caret at `cursorLine`.
function applyBlockEdit(view: EditorView, text: string, cursorLine: number) {
  const outLines = text.split("\n");
  const cl = Math.min(Math.max(cursorLine, 1), outLines.length);
  let pos = 0;
  for (let i = 0; i < cl - 1; i++) pos += outLines[i].length + 1;
  view.dispatch({
    changes: { from: 0, to: view.state.doc.length, insert: text },
    selection: { anchor: pos },
    scrollIntoView: true,
    userEvent: "input.block",
  });
  view.focus();
}

/**
 * The open note's name as a link names it, for "copy link to block". A
 * function, read when the menu is used, so a rename since the editor was made
 * is followed.
 */
export const noteLinkName = Facet.define<() => string, () => string>({
  combine: (values) => values[0] ?? (() => ""),
});

/**
 * Copy `[[Note#^id]]` for a block, adding `^id` to the line first when it has
 * none (lib/markdown/block-refs.ts). The line is the caret's when the caret is
 * in the block — one list item, say — and the block's last line otherwise.
 */
function copyBlockLink(view: EditorView, startLine: number) {
  const doc = view.state.doc;
  const block = blockAtLine(doc.toString(), startLine);
  if (!block) return;
  const caret = doc.lineAt(view.state.selection.main.head).number;
  const lineNo = caret >= block.start && caret <= block.end ? caret : block.end;
  const line = doc.line(Math.min(lineNo, doc.lines));
  const existing = BLOCK_ID_RE.exec(line.text);
  let id = existing?.[1];
  if (!id) {
    id = newBlockId(doc.toString());
    const end = line.from + line.text.replace(/\s+$/, "").length;
    view.dispatch({ changes: { from: end, to: line.to, insert: ` ^${id}` }, userEvent: "input.block" });
  }
  const name = view.state.facet(noteLinkName)();
  const link = name ? `[[${name}#^${id}]]` : `#^${id}`;
  void navigator.clipboard?.writeText(link).catch(() => {});
}

// --- Block menu (click the grip) ---------------------------------------------

function openBlockMenu(view: EditorView, startLine: number, anchor: HTMLElement) {
  const entries: MenuEntry[] = [];
  const turn = (label: string, type: BlockType) =>
    entries.push({
      label,
      run: () => {
        const t = transformBlock(view.state.doc.toString(), startLine, type);
        if (t != null) applyBlockEdit(view, t, startLine);
      },
    });

  // Fold or unfold the section a heading (or list item) heads.
  const line = view.state.doc.line(Math.min(startLine, view.state.doc.lines));
  let folded: { from: number; to: number } | null = null;
  foldedRanges(view.state).between(line.to, line.to + 1, (from, to) => {
    if (from === line.to) folded = { from, to };
  });
  const range = folded ?? foldable(view.state, line.from, line.to);
  if (range) {
    const r = range;
    entries.push({
      label: folded ? "展開する" : "折りたたむ",
      run: () => {
        view.dispatch({ effects: (folded ? unfoldEffect : foldEffect).of(r) });
      },
    });
    entries.push("divider");
  }

  entries.push({ label: "ブロックへのリンクをコピー", run: () => copyBlockLink(view, startLine) });
  entries.push("divider");

  entries.push({ section: "変換" });
  turn("テキスト", "text");
  turn("見出し 1", "h1");
  turn("見出し 2", "h2");
  turn("見出し 3", "h3");
  turn("箇条書き", "bullet");
  turn("番号付き", "ordered");
  turn("引用", "quote");
  turn("ToDo", "todo");
  entries.push("divider");
  entries.push({
    label: "複製",
    run: () => {
      const r = duplicateBlock(view.state.doc.toString(), startLine);
      if (r) applyBlockEdit(view, r.text, r.cursorLine);
    },
  });
  entries.push({
    label: "削除",
    run: () => {
      const r = deleteBlock(view.state.doc.toString(), startLine);
      if (r) applyBlockEdit(view, r.text, r.cursorLine);
    },
  });

  // The grip lives in the margin, so the menu goes beside it rather than under
  // it. Focus lands on the first item (↑/↓ walk them); Escape hands it back to
  // the editor.
  openDomMenu({
    anchor,
    entries,
    placement: "right",
    scroller: view.scrollDOM,
    restoreFocus: () => view.focus(),
  });
}

class BlockHandle extends GutterMarker {
  constructor(
    readonly startLine: number,
    /** Notion-style reveal: only the hovered block's handle is fully shown. */
    readonly hovered: boolean,
    /** The block the caret is in — its handle is shown even without a hover. */
    readonly active: boolean,
    /**
     * Set when the handle is drawn against a block widget rather than a line.
     * The gutter element already spans the widget's whole height there, so the
     * centering below would push the handle out of it.
     */
    readonly onWidget = false,
  ) {
    super();
  }

  eq(other: BlockHandle): boolean {
    return (
      other.startLine === this.startLine &&
      other.hovered === this.hovered &&
      other.active === this.active &&
      other.onWidget === this.onWidget
    );
  }

  toDOM(view: EditorView): Node {
    const wrap = document.createElement("div");
    wrap.className = "cm-block-handle";
    if (this.hovered) wrap.classList.add("cm-block-handle-hover");
    if (this.active) wrap.classList.add("cm-block-handle-active");

    const insert = document.createElement("button");
    insert.type = "button";
    insert.className = "cm-block-insert";
    insert.title = "Insert block below";
    insert.setAttribute("aria-label", "Insert block below");
    insert.textContent = "+";
    insert.addEventListener("mousedown", (e) => e.preventDefault());
    insert.addEventListener("click", (e) => {
      e.preventDefault();
      e.stopPropagation();
      insertBlockBelow(view, this.startLine);
    });

    const grip = document.createElement("button");
    grip.type = "button";
    grip.className = "cm-block-grip";
    grip.draggable = true;
    grip.title = "Drag to move";
    grip.setAttribute("aria-label", "Drag to move block");
    grip.textContent = "⠿";
    grip.addEventListener("dragstart", (e) => {
      draggedLine = this.startLine;
      const sel = view.state.field(blockSelField, false) ?? null;
      draggedRange =
        sel && this.startLine >= sel.range.start && this.startLine <= sel.range.end ? sel.range : null;
      e.dataTransfer?.setData("text/plain", "");
      if (e.dataTransfer) {
        e.dataTransfer.effectAllowed = "move";
        // Make the whole block follow the cursor during the drag, rather than
        // the default drag image (just the tiny grip button).
        const ghost = buildBlockDragImage(view, this.startLine, draggedRange);
        if (ghost) {
          e.dataTransfer.setDragImage(ghost, 16, 12);
          // The browser snapshots the image synchronously; drop the node next
          // frame so it never lingers in the DOM.
          requestAnimationFrame(() => ghost.remove());
        }
      }
    });
    grip.addEventListener("dragend", () => {
      draggedLine = null;
      draggedRange = null;
      view.dispatch({ effects: setDrop.of(null) });
    });
    // A plain click (no drag) opens the block menu (turn into / duplicate /
    // delete). Drag and click don't both fire, so this coexists with dragging.
    grip.addEventListener("click", (e) => {
      e.preventDefault();
      e.stopPropagation();
      // Shift+click: select from the caret's block (or the selection's
      // first) to this one (#883).
      if (e.shiftKey) {
        selectBlocksTo(view, this.startLine);
        return;
      }
      const sel = view.state.field(blockSelField, false) ?? null;
      if (sel && this.startLine >= sel.range.start && this.startLine <= sel.range.end) {
        openRangeMenu(view, sel, grip);
        return;
      }
      if (sel) view.dispatch({ effects: setBlockSel.of(null) });
      openBlockMenu(view, this.startLine, grip);
    });

    wrap.appendChild(insert);
    wrap.appendChild(grip);

    // The gutter marker only covers the block's first line, so a multi-line
    // block (a fence, a table, a wrapped list item) would hang its handle at
    // the top. Shift it down to the block's vertical midpoint so the handle
    // sits centered on the whole block.
    const doc = view.state.doc;
    const block = this.onWidget ? null : blockAtLine(doc.toString(), this.startLine);
    if (block && block.end > block.start) {
      const first = view.lineBlockAt(doc.line(Math.min(block.start, doc.lines)).from);
      const last = view.lineBlockAt(doc.line(Math.min(block.end, doc.lines)).to);
      const offset = (last.bottom - first.top - first.height) / 2;
      if (Number.isFinite(offset) && offset > 0.5) {
        wrap.style.transform = `translateY(${offset}px)`;
      }
    }
    return wrap;
  }
}

function blockMarkers(view: EditorView) {
  const builder = new RangeSetBuilder<GutterMarker>();
  const hovered = view.state.field(hoverField, false) ?? null;
  const active = activeBlockStart(view.state);
  for (const b of blocksOf(view.state)) {
    const line = view.state.doc.line(Math.min(b.start, view.state.doc.lines));
    builder.add(
      line.from,
      line.from,
      new BlockHandle(b.start, b.start === hovered, b.start === active),
    );
  }
  return builder.finish();
}

const blockGutterExt = gutter({
  class: "cm-block-gutter",
  markers: (view) => blockMarkers(view),
  // A gutter draws markers against *lines*, and a rendered table, fence or rule
  // has none — its source lines are replaced by a block widget. So exactly the
  // blocks most worth a drag handle were the ones without one. Map the widget
  // back to the block it stands for and hand it the same handle.
  widgetMarker: (view, _widget, block) => {
    const start = blockAt(view.state, view.state.doc.lineAt(block.from).number);
    if (!start) return null;
    const hovered = view.state.field(hoverField, false) ?? null;
    const active = activeBlockStart(view.state);
    return new BlockHandle(
      start.start,
      start.start === hovered,
      start.start === active,
      true,
    );
  },
});

// Pointer/drag tracking for the whole editor. These listeners live on
// `view.dom` (the outer element) via a ViewPlugin, NOT EditorView's
// domEventHandlers: those only attach to the content DOM, and the gutter —
// where the drag handle lives and every drag starts — is a sibling of it. With
// content-only handlers the hover highlight died the moment the pointer moved
// toward the grip, and a drag showed no indicator (and dropped nothing) until
// the pointer crossed into the text column.
const pointerPlugin = ViewPlugin.define((view) => {
  const dom = view.dom;

  const onDragover = (e: DragEvent) => {
    if (draggedLine == null) return;
    e.preventDefault();
    if (e.dataTransfer) e.dataTransfer.dropEffect = "move";
    let drop = dropAt(view, e.clientX, e.clientY);
    if (drop && drop.start === draggedLine) drop = null;
    if (drop && draggedRange && drop.start >= draggedRange.start && drop.end <= draggedRange.end) drop = null;
    const cur = view.state.field(dropField);
    const same =
      cur === drop ||
      (cur != null &&
        drop != null &&
        cur.start === drop.start &&
        cur.end === drop.end &&
        cur.place === drop.place);
    // Only dispatch on change — dragover fires continuously, and dispatching
    // every event would rebuild decorations/gutter markers nonstop mid-drag.
    if (!same) view.dispatch({ effects: setDrop.of(drop) });
  };

  const onDrop = (e: DragEvent) => {
    if (draggedLine == null) return;
    e.preventDefault();
    performDrop(view, e.clientX, e.clientY);
    draggedLine = null;
    draggedRange = null;
    view.dispatch({ effects: setDrop.of(null) });
  };

  const onMousemove = (e: MouseEvent) => {
    if (draggedLine != null) return;
    // Non-precise fallback keeps the hover alive over the gutter, so the
    // block-range highlight stays on while reaching for (and grabbing) the
    // handle instead of flickering out at the text edge.
    const pos = dropTargetPos(view, e.clientX, e.clientY);
    const ln = view.state.doc.lineAt(pos).number;
    const block = blockAt(view.state, ln)?.start ?? null;
    if (view.state.field(hoverField) !== block) {
      view.dispatch({ effects: setHover.of(block) });
    }
  };

  const onMouseleave = () => {
    if (view.state.field(hoverField) !== null) {
      view.dispatch({ effects: setHover.of(null) });
    }
  };

  dom.addEventListener("dragover", onDragover);
  dom.addEventListener("drop", onDrop);
  dom.addEventListener("mousemove", onMousemove);
  dom.addEventListener("mouseleave", onMouseleave);
  return {
    destroy() {
      dom.removeEventListener("dragover", onDragover);
      dom.removeEventListener("drop", onDrop);
      dom.removeEventListener("mousemove", onMousemove);
      dom.removeEventListener("mouseleave", onMouseleave);
    },
  };
});

export function blockGutter(): Extension {
  return [
    blockGutterExt,
    dropField,
    dropDecorations,
    hoverField,
    hoverLayer,
    pointerPlugin,
    blockMoveKeymap,
    blockSelField,
    blockSelDecorations,
    blockSelKeymap,
  ];
}
