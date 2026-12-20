// Tab and Shift-Tab on a list item: nest it under the item above, or bring it
// back out — as Markdown nests, and with the numbers following.
//
// Tab used to indent by the editor's indent unit, two spaces. Under `3. ` that
// is not a nested item at all: CommonMark nests a line under an item only from
// the item's text column, three columns in for `3. `, so `  4. x` was the
// fourth item of the same list, indented. The read view showed it as one, and
// the number it kept, 4, was the number of the list it had not left.
//
// So an item goes to the text column of the item above it (or back to its
// parent's column), its own sub-items travel with it, and each ordered list it
// touches is renumbered: a nested list from 1 (drawn a, b, c — see
// live-preview.ts and the read view's `ol ol`), a top-level one from whatever
// its first item says.

import { EditorSelection, type ChangeSpec } from "@codemirror/state";
import type { EditorView } from "@codemirror/view";

const ITEM = /^( *)([-*+]|(\d{1,9})([.)]))( +|$)/;

type Item = {
  indent: number;
  /** Where the item's text starts: the column a nested item goes to. */
  content: number;
  ordered: boolean;
  delim: string;
};

function parse(line: string): Item | null {
  const m = ITEM.exec(line);
  if (!m) return null;
  const marker = m[2].length;
  const gap = Math.max(1, m[5].length);
  return {
    indent: m[1].length,
    content: m[1].length + marker + gap,
    ordered: m[3] !== undefined,
    delim: m[4] ?? "",
  };
}

const blank = (line: string) => line.trim() === "";
const indentOf = (line: string) => /^ */.exec(line)![0].length;

/** Moves line `i` and the lines under it by `delta` columns. */
function shiftBlock(lines: string[], i: number, delta: number): void {
  const base = indentOf(lines[i]);
  let end = i + 1;
  while (end < lines.length && (blank(lines[end]) || indentOf(lines[end]) > base)) end++;
  // Trailing blank lines belong to whatever comes next, not to this item.
  while (end > i + 1 && blank(lines[end - 1])) end--;
  for (let k = i; k < end; k++) {
    if (blank(lines[k])) continue;
    lines[k] = delta > 0 ? " ".repeat(delta) + lines[k] : lines[k].slice(Math.min(-delta, indentOf(lines[k])));
  }
}

/**
 * Renumbers the ordered list that line `i` is an item of, at its own level. A
 * nested list counts from 1; a top-level one keeps its first number.
 */
function renumberAt(lines: string[], i: number): void {
  const item = parse(lines[i]);
  if (!item?.ordered) return;
  const level = item.indent;
  const inRun = (k: number): "item" | "skip" | "stop" => {
    const line = lines[k];
    if (blank(line) || indentOf(line) > level) return "skip";
    const p = parse(line);
    return p && p.indent === level && p.ordered ? "item" : "stop";
  };
  let first = i;
  for (let k = i - 1; k >= 0; k--) {
    const r = inRun(k);
    if (r === "stop") break;
    if (r === "item") first = k;
  }
  let n = level === 0 ? Number(ITEM.exec(lines[first])![3]) : 1;
  for (let k = first; k < lines.length; k++) {
    const r = inRun(k);
    if (r === "stop") break;
    if (r === "skip") continue;
    lines[k] = lines[k].replace(/^( *)\d{1,9}([.)])/, `$1${n}$2`);
    n += 1;
  }
}

/** Tab on list line `i`: the lines after, or null when it cannot nest. */
export function indentListItem(source: readonly string[], i: number): string[] | null {
  const cur = parse(source[i]);
  if (!cur) return null;
  // The sibling above, which becomes the parent.
  let parent: Item | null = null;
  let parentLine = -1;
  for (let k = i - 1; k >= 0; k--) {
    const line = source[k];
    if (blank(line)) continue;
    const p = parse(line);
    if (p && p.indent === cur.indent) {
      parent = p;
      parentLine = k;
      break;
    }
    if (indentOf(line) <= cur.indent) break; // the first item: nothing to nest under
  }
  if (!parent) return null;
  const lines = [...source];
  shiftBlock(lines, i, parent.content - cur.indent);
  renumberAt(lines, i);
  renumberAt(lines, parentLine);
  return lines;
}

/** Shift-Tab on list line `i`: the lines after, or null at the top level. */
export function outdentListItem(source: readonly string[], i: number): string[] | null {
  const cur = parse(source[i]);
  if (!cur || cur.indent === 0) return null;
  let parent: Item | null = null;
  for (let k = i - 1; k >= 0; k--) {
    const line = source[k];
    if (blank(line)) continue;
    const p = parse(line);
    if (p && p.indent < cur.indent) {
      parent = p;
      break;
    }
    if (!p && indentOf(line) < cur.indent) break;
  }
  if (!parent) return null;
  const lines = [...source];
  // The siblings after it stay where they are, and so become its sub-items.
  const nextSibling = (() => {
    for (let k = i + 1; k < source.length; k++) {
      if (blank(source[k])) continue;
      const p = parse(source[k]);
      if (p && p.indent === cur.indent) return k;
      if (indentOf(source[k]) <= cur.indent) return -1;
    }
    return -1;
  })();
  shiftBlock(lines, i, parent.indent - cur.indent);
  renumberAt(lines, i);
  if (nextSibling >= 0) renumberAt(lines, nextSibling);
  return lines;
}

/** The smallest change that turns `a` into `b`. */
function lineChange(from: number, a: string, b: string): ChangeSpec | null {
  if (a === b) return null;
  let start = 0;
  while (start < a.length && start < b.length && a[start] === b[start]) start++;
  let end = 0;
  while (
    end < a.length - start &&
    end < b.length - start &&
    a[a.length - 1 - end] === b[b.length - 1 - end]
  )
    end++;
  return { from: from + start, to: from + a.length - end, insert: b.slice(start, b.length - end) };
}

function listCommand(op: typeof indentListItem) {
  return (view: EditorView): boolean => {
    const { state } = view;
    const sel = state.selection.main;
    const line = state.doc.lineAt(sel.head);
    // One line at a time; a selection across lines indents as it always has.
    if (state.doc.lineAt(sel.anchor).number !== line.number) return false;
    if (!parse(line.text)) return false;
    const source = state.doc.toString().split("\n");
    const next = op(source, line.number - 1);
    // A list item that cannot move is still a list item: Tab does nothing
    // rather than push the marker off its column.
    if (!next) return true;
    const changes: ChangeSpec[] = [];
    let pos = 0;
    for (let k = 0; k < source.length; k++) {
      const c = lineChange(pos, source[k], next[k]);
      if (c) changes.push(c);
      pos += source[k].length + 1;
    }
    const changeSet = state.changes(changes);
    // Keep the caret on the same text: after the marker, by the same amount.
    const doc = changeSet.apply(state.doc);
    const after = doc.line(line.number);
    const oldItem = ITEM.exec(line.text)!;
    const newItem = ITEM.exec(after.text);
    const offset = Math.max(0, sel.head - line.from - oldItem[0].length);
    const head = newItem
      ? Math.min(after.to, after.from + newItem[0].length + offset)
      : changeSet.mapPos(sel.head);
    view.dispatch({
      changes: changeSet,
      selection: EditorSelection.cursor(head),
      scrollIntoView: true,
      userEvent: "input.indent",
    });
    return true;
  };
}

export const indentListCommand = listCommand(indentListItem);
export const outdentListCommand = listCommand(outdentListItem);
