// Caret motion around rendered block widgets (fenced code, tables, `---`).
//
// Those widgets replace several source lines with one block and register
// themselves as atomic ranges (see fence-widgets / table-widget), which is what
// keeps motion commands from dropping the caret inside a collapsed block. Two
// things go wrong on top of that, and this module fixes both:
//
// 1. Vertical (↑/↓). CodeMirror's own vertical motion is atomic-aware, so it
//    steps over a whole block in a single press — that reads as "jumping by
//    block". We detect exactly that case (a normal ↑/↓ that would land more
//    than one line away because it skipped a collapsed block) and instead enter
//    the block: put the caret on the block's near edge by an explicit
//    selection, which reveals its source (the widget un-renders while the caret
//    is inside). Subsequent presses walk the revealed source line by line, and
//    leaving it re-collapses the block. Because entry is an explicit selection
//    (not a geometry-based landing) there's no mid-motion caret drift (#308).
//    A block can opt out of that source reveal and be entered as itself
//    instead, by registering a `blockEntry` handler — which is how ↑/↓ walk
//    into a live table's cells rather than into its pipes.
//
// 2. The goal column. CodeMirror remembers the x a vertical run started from
//    and threads it through `moveVertically`, so ↑/↓ hold their column across
//    short lines. But `skipAtoms` — which runs on *every* motion crossing an
//    atomic range — rebuilds the range as `EditorSelection.cursor(pos, assoc)`
//    and silently drops that goal column. In a document full of block widgets
//    that fires constantly (a lone `---` between paragraphs is enough), so the
//    caret kept forgetting its column mid-run. Every dispatch here re-attaches
//    it, which is also why this module now owns ↑/↓ outright instead of falling
//    through to the default binding.
//
// 3. Horizontal (←/→). Atomic ranges are meant to make ←/→ step *over* a
//    rendered block. They don't quite: `skipAtomicRanges` only fires for a
//    position *strictly* inside a range, so a single ←/→ lands exactly on the
//    block's first/last offset — which the widget builders count as "caret
//    inside", so the block un-renders and the caret is stranded in source the
//    user never asked to open. We detect that adjacency and jump clear to the
//    far side, leaving the block rendered.

import {
  EditorSelection,
  type Extension,
  Facet,
  type SelectionRange,
} from "@codemirror/state";
import { type Command, EditorView, keymap } from "@codemirror/view";

/** A rendered block's document range, as registered in `EditorView.atomicRanges`. */
export type BlockRange = { from: number; to: number };

/**
 * A block's chance to be entered *as itself* instead of by revealing its
 * source. Called when ↑/↓ is about to step into the block occupying 1-based
 * `line`, travelling in `forward`'s direction, from a caret at `goalX` px from
 * the content box's left edge. Return true to claim the press — the block is
 * then responsible for wherever focus ends up, and the caret is left alone.
 *
 * A table uses this to put the cursor in the cell the caret was heading for
 * (see table-widget.ts); anything that doesn't register a handler keeps the
 * caret-into-source behaviour described above.
 */
export type BlockEntry = (
  view: EditorView,
  line: number,
  forward: boolean,
  goalX: number | undefined,
) => boolean;

export const blockEntry = Facet.define<BlockEntry>();

/**
 * The document line a ↑/↓ press should enter when CodeMirror's vertical motion
 * skipped a whole collapsed block, as a 1-based line number — or null when
 * nothing was skipped (the caret just moves normally).
 *
 * A skip happened iff the landing line is more than one line away: the block
 * therefore occupies the line immediately next to the caret, in the direction
 * of travel, and that's the line to enter.
 */
export function blockEntryLine(
  curLine: number,
  landLine: number,
  forward: boolean,
): number | null {
  if (forward) return landLine > curLine + 1 ? curLine + 1 : null;
  return landLine < curLine - 1 ? curLine - 1 : null;
}

/**
 * True when a ↓ press should add a line rather than move.
 *
 * At the end of the document ↓ has nothing to do and did nothing at all, which
 * leaves a note ending in a table or a fence with no way to type past it: the
 * last block is the last line, and there is nowhere to put the caret. One blank
 * line is enough to fix that, and it is self-limiting — once it exists the last
 * line is empty and further presses go back to doing nothing.
 */
export function appendsTrailingBlank(
  lineNumber: number,
  lineText: string,
  lineCount: number,
  forward: boolean,
): boolean {
  return forward && lineNumber === lineCount && lineText.length > 0;
}

/**
 * Where a ←/→ press should land when the caret sits immediately outside a
 * rendered block — the offset just past the block's far edge, so it stays
 * rendered. Returns null when no block is adjacent (default motion applies) or
 * when the block runs to the document edge (there is no "past" to land on, so
 * the default's reveal-in-place is the only sensible outcome).
 */
export function blockStepTarget(
  pos: number,
  docLength: number,
  forward: boolean,
  blocks: readonly BlockRange[],
): number | null {
  for (const b of blocks) {
    if (forward && b.from === pos + 1) return b.to < docLength ? b.to + 1 : null;
    if (!forward && b.to === pos - 1) return b.from > 0 ? b.from - 1 : null;
  }
  return null;
}

/**
 * The goal column of the run in progress, remembered per view.
 *
 * `skipAtoms` is not the only thing that drops a range's goal column: any
 * re-dispatch of the selection rebuilds the range without it, and landing on a
 * blank line does exactly that (the DOM selection there doesn't round-trip
 * cleanly, so CodeMirror syncs it back as a plain cursor). A run crossing one
 * blank line therefore forgot its column and continued from the left margin.
 * Remembering the goal against the position we dispatched it to survives that,
 * and a mousedown drops it — a click starts a new run.
 */
const goalRun = new WeakMap<EditorView, { head: number; goal: number }>();

/**
 * The goal column to carry on the next selection, in px from the content box's
 * left edge. Reuses the one already on the range (or the one remembered for
 * this caret) when a vertical run is in progress; otherwise measures the caret
 * so this press starts the run. Returns undefined when the caret has no
 * coordinates yet (view not measured), which just falls back to CodeMirror's
 * own behavior.
 */
function goalColumnOf(
  view: EditorView,
  range: SelectionRange,
): number | undefined {
  if (range.goalColumn != null) return range.goalColumn;
  const run = goalRun.get(view);
  if (run && run.head === range.head) return run.goal;
  const coords = view.coordsAtPos(range.head, range.assoc || -1);
  if (!coords) return undefined;
  return coords.left - view.contentDOM.getBoundingClientRect().left;
}

/** Rendered blocks touching `pos`, read from the atomic-range providers. */
function blocksNear(view: EditorView, pos: number): BlockRange[] {
  const out: BlockRange[] = [];
  for (const provider of view.state.facet(EditorView.atomicRanges)) {
    provider(view).between(pos - 1, pos + 1, (from, to) => {
      out.push({ from, to });
    });
  }
  return out;
}

/**
 * Where the document ended right after Down added a line at the bottom, per
 * editor. While it still ends there, the empty last line is the one Down
 * made, and Down makes no other: one line per press-run, not one per press.
 * Shared with the editor's own end-of-note binding (markdown-editor.tsx),
 * which adds the line in the cases this module leaves to it.
 */
export const trailingLineAddedAt = new WeakMap<EditorView, number>();

/** A plain, single caret — the only shape these commands handle. */
function loneCaret(view: EditorView): SelectionRange | null {
  const sel = view.state.selection.main;
  if (!sel.empty || view.state.selection.ranges.length !== 1) return null;
  return sel;
}

function stepByLine(view: EditorView, forward: boolean): boolean {
  const sel = loneCaret(view);
  if (!sel) return false;
  const { state } = view;

  const goal = goalColumnOf(view, sel);
  const curLine = state.doc.lineAt(sel.head);

  if (appendsTrailingBlank(curLine.number, curLine.text, state.doc.lines, forward)) {
    view.dispatch({
      changes: { from: state.doc.length, insert: "\n" },
      selection: { anchor: state.doc.length + 1 },
      scrollIntoView: true,
      userEvent: "input",
    });
    trailingLineAddedAt.set(view, view.state.doc.length);
    return true;
  }
  // Where a normal (atomic-aware) vertical move would land. The goal has to be
  // handed *in*: `moveVertically` reads it off the range it's given, and the
  // range in the state has usually had it stripped — which is what made a run
  // crossing a blank line continue from the left margin.
  const from =
    sel.goalColumn == null && goal != null
      ? EditorSelection.cursor(sel.head, sel.assoc, undefined, goal)
      : sel;
  const landed = view.moveVertically(from, forward);
  const landLine = state.doc.lineAt(landed.head);

  const entry = blockEntryLine(curLine.number, landLine.number, forward);
  // A block that can be entered as itself (a live table) takes the press here,
  // before the caret would be dropped into its source.
  if (entry !== null) {
    for (const handler of state.facet(blockEntry)) {
      if (handler(view, entry, forward, goal)) return true;
    }
  }
  // Entering a collapsed block lands on its near edge; otherwise keep exactly
  // where CodeMirror's own motion landed — this pass exists to re-attach the
  // goal column that `skipAtoms` drops, not to second-guess the geometry.
  const head =
    entry === null
      ? landed.head
      : forward
        ? state.doc.line(entry).from
        : state.doc.line(entry).to;

  // At the document edges there is nowhere to go; let the default no-op.
  if (head === sel.head) return false;

  const assoc = entry === null ? landed.assoc : forward ? 1 : -1;
  if (goal != null) goalRun.set(view, { head, goal });
  view.dispatch({
    selection: EditorSelection.cursor(head, assoc, undefined, goal),
    scrollIntoView: true,
    userEvent: "select",
  });
  return true;
}

function stepOverBlock(view: EditorView, forward: boolean): boolean {
  const sel = loneCaret(view);
  if (!sel) return false;

  const target = blockStepTarget(
    sel.head,
    view.state.doc.length,
    forward,
    blocksNear(view, sel.head),
  );
  if (target === null) return false;

  view.dispatch({
    // A horizontal move starts a fresh column, so no goal column is carried.
    selection: EditorSelection.cursor(target, forward ? 1 : -1),
    scrollIntoView: true,
    userEvent: "select",
  });
  return true;
}

const arrowDown: Command = (view) => stepByLine(view, true);
const arrowUp: Command = (view) => stepByLine(view, false);
const arrowRight: Command = (view) => stepOverBlock(view, true);
const arrowLeft: Command = (view) => stepOverBlock(view, false);

/**
 * Keymap owning plain ↑/↓/←/→ around rendered block widgets. Must sit before
 * the default keymap so it claims the arrow keys first (and after the
 * completion keymap, which legitimately owns ↑/↓ while its popup is open).
 * ←/→ fall through to the default whenever no rendered block is adjacent;
 * ↑/↓ fall through only at the document edges.
 */
export function lineMotionKeymap(): Extension {
  return [
    keymap.of([
      { key: "ArrowDown", run: arrowDown },
      { key: "ArrowUp", run: arrowUp },
      { key: "ArrowRight", run: arrowRight },
      { key: "ArrowLeft", run: arrowLeft },
    ]),
    // Placing the caret by hand ends the vertical run, so the next ↑/↓ measures
    // the new column instead of resuming the old one.
    EditorView.domEventHandlers({
      mousedown(_event, view) {
        goalRun.delete(view);
        return false;
      },
    }),
  ];
}
