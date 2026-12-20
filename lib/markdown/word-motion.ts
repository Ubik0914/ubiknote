// Word-by-word caret motion that knows where a Japanese word ends.
//
// ⌃←/→ — ⌥←/→ on a Mac, with Shift to take the text along — moves by "group",
// and a group is a run of characters CodeMirror's categoriser calls the same
// kind. Every kana and every kanji is a word character, and Japanese is
// written without spaces, so 「吾輩は猫である」 is one group: a single press
// crosses the whole sentence. In Japanese prose the key does nothing useful.
//
// `Intl.Segmenter` is the browser's own word segmentation — the same one that
// decides what a double-click selects — so the dictionary is the platform's
// and not one this app has to carry or keep current. ICU picks it by script
// rather than by locale, so this reads Japanese the same whatever language
// the browser is set to.
//
// It is *added* to what CodeMirror already does rather than replacing it. The
// caret stops where it used to, and also at the near edge of the segmenter's
// next word, whichever comes first. Nothing that was a stop stops being one,
// which is what keeps English and code moving exactly as before: `don't` is
// still three stops and not one, `...` is still one press and not three.
// Japanese gains the stops it never had. Only the edge of a *word-like*
// segment counts — spaces and punctuation stay CodeMirror's business, since
// it already crosses a run of them in one press.
//
// Every stop this adds is inside the line the caret is already on. Crossing a
// line falls through to CodeMirror, which is the part that knows how to step
// over a rendered block (see line-motion.ts) — and a line that is inside a
// rendered block has the caret in it, which means the block is open anyway.

import {
  EditorSelection,
  type Extension,
  type SelectionRange,
} from "@codemirror/state";
import { type Command, Direction, EditorView, keymap } from "@codemirror/view";

const segmenter =
  typeof Intl !== "undefined" && "Segmenter" in Intl
    ? new Intl.Segmenter(undefined, { granularity: "word" })
    : null;

/** One word-like segment, as offsets into the line it was found in. */
type Word = { from: number; to: number };

// One line's worth, remembered: a press repeats on the line the caret is on,
// and segmenting a long paragraph on every keystroke is the one cost here.
let lastText: string | null = null;
let lastWords: readonly Word[] = [];

function wordsIn(text: string): readonly Word[] {
  if (text === lastText) return lastWords;
  const words: Word[] = [];
  if (segmenter) {
    for (const seg of segmenter.segment(text)) {
      if (seg.isWordLike) {
        words.push({ from: seg.index, to: seg.index + seg.segment.length });
      }
    }
  }
  lastText = text;
  lastWords = words;
  return words;
}

/**
 * Where the end of the first word that finishes after `pos` is, or null when
 * no word does — the rest of the line is spaces, punctuation, or nothing.
 */
export function wordStopAfter(text: string, pos: number): number | null {
  for (const word of wordsIn(text)) if (word.to > pos) return word.to;
  return null;
}

/** Where the last word that begins before `pos` begins, or null. */
export function wordStopBefore(text: string, pos: number): number | null {
  let found: number | null = null;
  for (const word of wordsIn(text)) {
    if (word.from >= pos) break;
    found = word.from;
  }
  return found;
}

/**
 * Where a press should land: the nearer of CodeMirror's own group stop and
 * the segmenter's next word edge.
 */
function wordHead(
  view: EditorView,
  range: SelectionRange,
  forward: boolean,
): SelectionRange {
  const byGroup = view.moveByGroup(range, forward);
  const line = view.state.doc.lineAt(range.head);
  const at = range.head - line.from;
  const stop = forward
    ? wordStopAfter(line.text, at)
    : wordStopBefore(line.text, at);
  if (stop === null) return byGroup;
  const head = line.from + stop;
  // Not past where CodeMirror was going, and not standing still.
  if (forward ? head >= byGroup.head : head <= byGroup.head) return byGroup;
  return EditorSelection.cursor(head, forward ? -1 : 1);
}

/** As `moveSel`/`extendSel` in @codemirror/commands, which are not exported. */
function apply(
  view: EditorView,
  ranges: readonly SelectionRange[],
  includeAssoc: boolean,
): boolean {
  const selection = EditorSelection.create(ranges, view.state.selection.mainIndex);
  if (selection.eq(view.state.selection, includeAssoc)) return false;
  view.dispatch({ selection, scrollIntoView: true, userEvent: "select" });
  return true;
}

function moveByWord(view: EditorView, forward: boolean): boolean {
  return apply(
    view,
    view.state.selection.ranges.map((range) =>
      // A selection collapses to its edge without going anywhere, which is
      // what the plain group commands do.
      range.empty
        ? wordHead(view, range, forward)
        : EditorSelection.cursor(forward ? range.to : range.from),
    ),
    true,
  );
}

function selectByWord(view: EditorView, forward: boolean): boolean {
  return apply(
    view,
    view.state.selection.ranges.map((r) => {
      // A selection made without a direction (double-click, ⌘A) grows from
      // whichever end the press is heading away from.
      const range =
        r.undirectional && r.head >= r.anchor !== forward
          ? EditorSelection.range(r.head, r.anchor)
          : r;
      const head = wordHead(view, range, forward);
      return EditorSelection.range(
        range.anchor,
        head.head,
        head.goalColumn,
        head.bidiLevel || undefined,
        head.assoc,
      );
    }),
    false,
  );
}

const ltrAtCursor = (view: EditorView) =>
  view.textDirectionAt(view.state.selection.main.head) === Direction.LTR;

const cursorWordLeft: Command = (view) => moveByWord(view, !ltrAtCursor(view));
const cursorWordRight: Command = (view) => moveByWord(view, ltrAtCursor(view));
const selectWordLeft: Command = (view) => selectByWord(view, !ltrAtCursor(view));
const selectWordRight: Command = (view) => selectByWord(view, ltrAtCursor(view));

/**
 * The same chords the default keymap gives word motion, claimed first. Must
 * sit before the default keymap, which would otherwise answer them with the
 * group commands these stand in for.
 */
export function wordMotionKeymap(): Extension {
  return keymap.of([
    {
      key: "Mod-ArrowLeft",
      mac: "Alt-ArrowLeft",
      run: cursorWordLeft,
      shift: selectWordLeft,
      preventDefault: true,
    },
    {
      key: "Mod-ArrowRight",
      mac: "Alt-ArrowRight",
      run: cursorWordRight,
      shift: selectWordRight,
      preventDefault: true,
    },
  ]);
}
