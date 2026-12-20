// Footnotes in the editor: what they look like, and getting from one end of
// one to the other.
//
// The read view has had them all along — remark-gfm parses `[^4]` and builds
// the numbered list at the foot of the note. The editor had never heard of
// them. CodeMirror's Markdown grammar has no footnotes either, so it read
// `[^4]` as a shortcut link reference: the brackets took the marker colour and
// `^4` took the *link* colour, which in a dark theme is a red that says
// "broken". A footnote looked like a mistake.
//
// So two things live here. A pair of pure functions that say where the
// footnotes on a line and in a document are — the same answer the decoration
// and the click both need — and the CodeMirror extension that draws them and
// follows them.
//
// Deliberately a scan rather than a grammar extension. A Lezer inline parser
// would be the thorough answer and is a great deal more machinery for a
// bracket pair; what is wanted here is that the thing stops looking like a
// broken link and that clicking it goes somewhere, and a scan over the visible
// lines does both. Where the scan could be wrong — inside code, where `[^4]`
// is text — the extension asks the syntax tree, which does know.

import { syntaxTree } from "@codemirror/language";
import {
  EditorSelection,
  RangeSetBuilder,
  StateField,
  type EditorState,
  type Extension,
} from "@codemirror/state";
import { Decoration, type DecorationSet, EditorView } from "@codemirror/view";

/**
 * A footnote's label, as GFM writes it. The id runs to the closing bracket and
 * holds no spaces, which is what keeps `[^ ]` and a stray `[^` from matching.
 */
const LABEL = String.raw`\[\^([^\s\]]+)\]`;
/** A definition: the label at the start of its line, then a colon. */
const DEF = new RegExp(String.raw`^ {0,3}${LABEL}:`);
const ANY = new RegExp(LABEL, "g");

/** One footnote label, as offsets into whatever was scanned. */
export type FootnoteLabel = {
  id: string;
  /** `def` is the one that opens a definition line; everything else refers. */
  kind: "ref" | "def";
  /** The whole `[^id]`, not including a definition's colon. */
  from: number;
  to: number;
};

/** Whether the `[` at `at` is escaped — `\[^4]` is text, not a footnote. */
function escaped(text: string, at: number): boolean {
  let slashes = 0;
  for (let i = at - 1; i >= 0 && text[i] === "\\"; i--) slashes++;
  return slashes % 2 === 1;
}

/**
 * Every footnote label on one line, left to right.
 *
 * A definition line's own label is the one at its start; anything further
 * along refers, including inside a definition — a footnote may cite another.
 */
export function footnotesInLine(text: string): FootnoteLabel[] {
  const def = DEF.exec(text);
  const defAt = def ? def[0].indexOf("[") : -1;
  const out: FootnoteLabel[] = [];
  ANY.lastIndex = 0;
  let m: RegExpExecArray | null;
  while ((m = ANY.exec(text))) {
    if (escaped(text, m.index)) continue;
    out.push({
      id: m[1],
      kind: m.index === defAt ? "def" : "ref",
      from: m.index,
      to: m.index + m[0].length,
    });
  }
  return out;
}

/** The label `col` is inside, or null. */
export function footnoteAt(text: string, col: number): FootnoteLabel | null {
  for (const label of footnotesInLine(text)) {
    if (col >= label.from && col <= label.to) return label;
  }
  return null;
}

/**
 * Where `id`'s other end is, as an offset into `doc`.
 *
 * From a reference that is its definition; from a definition it is the first
 * place the note cites it. Null when the note only has one end — a reference
 * with nothing written for it yet, or a definition nobody uses, both of which
 * are ordinary states for a note being written.
 */
export function footnoteCounterpart(
  doc: string,
  label: Pick<FootnoteLabel, "id" | "kind">,
): { from: number; to: number } | null {
  const want = label.kind === "ref" ? "def" : "ref";
  let at = 0;
  for (const line of doc.split("\n")) {
    for (const found of footnotesInLine(line)) {
      if (found.id === label.id && found.kind === want) {
        return { from: at + found.from, to: at + found.to };
      }
    }
    at += line.length + 1;
  }
  return null;
}

/** The syntax tree's word for "this is code, leave it alone". */
function inCode(state: EditorState, pos: number): boolean {
  for (let node = syntaxTree(state).resolveInner(pos, 1); node; node = node.parent!) {
    if (/Code|Comment/.test(node.name)) return true;
    if (!node.parent) return false;
  }
  return false;
}

const REF_MARK = Decoration.mark({ class: "cm-footnote cm-footnote-ref" });
const DEF_MARK = Decoration.mark({ class: "cm-footnote cm-footnote-def" });

function footnoteDecorations(state: EditorState): DecorationSet {
  const builder = new RangeSetBuilder<Decoration>();
  for (let n = 1; n <= state.doc.lines; n++) {
    const line = state.doc.line(n);
    if (!line.text.includes("[^")) continue;
    for (const label of footnotesInLine(line.text)) {
      const from = line.from + label.from;
      if (inCode(state, from + 1)) continue;
      builder.add(from, line.from + label.to, label.kind === "def" ? DEF_MARK : REF_MARK);
    }
  }
  return builder.finish();
}

/**
 * The marks themselves.
 *
 * A StateField rather than a ViewPlugin over the visible ranges: the whole
 * document is scanned, which is the same shape live-preview.ts uses, and the
 * scan is a `includes("[^")` away from free on every line that has none.
 */
const footnoteField = StateField.define<DecorationSet>({
  create: footnoteDecorations,
  update(marks, tr) {
    return tr.docChanged ? footnoteDecorations(tr.state) : marks;
  },
  provide: (field) => EditorView.decorations.from(field),
});

/**
 * Follow the footnote under the pointer, if there is one.
 *
 * Called from the editor's own mousedown handler, so a footnote answers the
 * same gesture a link does — plain click while reading, ⌘/Ctrl+click while
 * writing — rather than inventing a second one. The caret lands on the other
 * end and the view scrolls to it; nothing is changed.
 */
export function followFootnoteAt(view: EditorView, pos: number): boolean {
  const line = view.state.doc.lineAt(pos);
  const label = footnoteAt(line.text, pos - line.from);
  if (!label) return false;
  if (inCode(view.state, line.from + label.from + 1)) return false;
  const other = footnoteCounterpart(view.state.doc.toString(), label);
  if (!other) return false;
  view.dispatch({
    selection: EditorSelection.cursor(other.to),
    scrollIntoView: true,
    userEvent: "select",
  });
  view.focus();
  return true;
}

/** Footnotes drawn as footnotes. */
export function footnoteMarks(): Extension {
  return footnoteField;
}
