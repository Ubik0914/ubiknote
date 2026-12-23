// Lightweight in-editor "live preview": hide the Markdown syntax markers on the
// lines you're not editing, so the source reads cleanly (Obsidian-style), then
// reveal them again on the line that holds the cursor.
//
// Whole blocks are rendered elsewhere and were never this module's job: tables
// by table-widget.ts and fenced code by fence-widgets.ts, both of which replace
// the block outright and show the source back when the caret enters it. What
// is left here is per-line: heading hashes, emphasis, strikethrough and
// inline-code marks, list markers, quote markers (with the quote's bar drawn
// on the line), the brackets and address of a link or a wiki link, a footnote
// reference's caret, and images with an address the browser can load as
// written.
//
// Lists stay line-for-line on purpose rather than becoming one <ul> widget. A
// list is edited line by line — that is the whole shape of it — and a widget
// over the block would take the caret out of the text it is meant to be in.
// Swapping the marker for the glyph it stands for gets the rendered reading
// with none of that: `- ` becomes a bullet, a task box becomes a box, and the
// line underneath is still an ordinary line of text.
//
// Markers are removed from the layout with Decoration.replace (by request:
// hidden, not merely dimmed). That does shift a line's width when the cursor
// enters/leaves it, which can nudge the goal-x column used by vertical
// arrow-key motion (#308) — an accepted trade for a clean source view.

import { syntaxTree } from "@codemirror/language";
import {
  type Range,
  RangeSetBuilder,
  StateField,
  type EditorState,
  type Extension,
} from "@codemirror/state";

import { parseFrontmatter } from "@/lib/markdown/frontmatter";
import { calloutKind } from "@/lib/markdown/rehype-callouts";
import {
  Decoration,
  type DecorationSet,
  EditorView,
  ViewPlugin,
  type ViewUpdate,
  WidgetType,
} from "@codemirror/view";

// Remove the marker glyphs entirely on non-cursor lines (they reappear on the
// line being edited). Replacing with nothing collapses the width so the text
// aligns to the margin, exactly like the read view.
const HIDE = Decoration.replace({});
const HEADING = /^(#{1,6})(\s+)/;
// A list line: indent, then a bullet or a number, then the space after it, and
// optionally a task box. The indent is deliberately not captured for hiding —
// it is what nests the item.
const LIST = /^([ \t]*)([-*+]|\d+[.)])([ \t]+)(\[([ xX])\][ \t]+)?/;
const FRONTMATTER = /^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/;

/**
 * What a list marker is shown as once its source is hidden.
 *
 * A widget rather than nothing, unlike every other marker here: a bullet that
 * vanished would leave the item indistinguishable from a paragraph, and the
 * point is to render the list, not to erase it. Ordered items keep their own
 * number, which is the content.
 */
class ListMarkWidget extends WidgetType {
  constructor(private readonly glyph: string) {
    super();
  }
  eq(other: ListMarkWidget) {
    return other.glyph === this.glyph;
  }
  toDOM() {
    const span = document.createElement("span");
    // A second class for the plain bullet, because it is the only glyph here
    // that is redrawn rather than shown: the read view's marker is CSS's own
    // `disc` and U+2022 in the note's typeface is not the same shape or size
    // as one. A task box is a box in both views and is left alone.
    span.className =
      this.glyph === BULLET ? "cm-list-mark cm-list-bullet" : "cm-list-mark";
    span.textContent = this.glyph;
    // Decorative: the text it stands for is still in the document, so a screen
    // reader that reads the line would otherwise hear the glyph twice.
    span.setAttribute("aria-hidden", "true");
    return span;
  }
  ignoreEvent() {
    return false;
  }
}

/**
 * The bullet an unordered item is shown as.
 *
 * The glyph is painted transparent and a dot is drawn in its box instead
 * (`.cm-list-bullet` in globals.css), and the box is as wide as the read
 * view's list indent, so the editor and the read view show the same mark in
 * the same place with the text starting at the same x.
 */
const BULLET = "\u2022 ";

/**
 * The `- ` of a bullet item on the line being edited, held to the same width
 * as the bullet it was shown as. Without it the text would jump left by most
 * of an indent each time the caret entered a list line and back each time it
 * left.
 */
const BULLET_SOURCE = Decoration.mark({ class: "cm-list-source" });

/**
 * A nested ordered item's number, drawn the way the read view draws it: a, b,
 * c one level in, i, ii, iii from two levels in (`ol ol` / `ol ol ol` in
 * globals.css). The source keeps its digits — Markdown has no letters — and
 * they are what the caret edits, so this is a picture of them.
 */
class OrderedMarkWidget extends WidgetType {
  constructor(private readonly label: string) {
    super();
  }
  eq(other: OrderedMarkWidget) {
    return other.label === this.label;
  }
  toDOM() {
    const span = document.createElement("span");
    span.className = "cm-list-mark cm-list-ordered";
    span.textContent = this.label;
    span.setAttribute("aria-hidden", "true");
    return span;
  }
  ignoreEvent() {
    return false;
  }
}

function alpha(n: number): string {
  let out = "";
  for (let k = n; k > 0; k = Math.floor((k - 1) / 26)) {
    out = String.fromCharCode(97 + ((k - 1) % 26)) + out;
  }
  return out || "a";
}

function roman(n: number): string {
  if (n <= 0 || n >= 4000) return String(n);
  const table: [number, string][] = [
    [1000, "m"], [900, "cm"], [500, "d"], [400, "cd"], [100, "c"], [90, "xc"],
    [50, "l"], [40, "xl"], [10, "x"], [9, "ix"], [5, "v"], [4, "iv"], [1, "i"],
  ];
  let out = "";
  let k = n;
  for (const [v, s] of table) while (k >= v) { out += s; k -= v; }
  return out;
}

/** How many ordered lists the item at `pos` sits in (1 at the top level). */
function orderedDepth(state: EditorState, pos: number): number {
  let depth = 0;
  for (let node = syntaxTree(state).resolveInner(pos, 1); node; node = node.parent!) {
    if (node.name === "OrderedList") depth++;
    if (!node.parent) break;
  }
  return depth;
}

/** An ordered item's marker as it is drawn, when it is nested; else null. */
function nestedOrderedLabel(state: EditorState, line: { from: number }, m: RegExpExecArray): string | null {
  const num = /^(\d+)([.)])$/.exec(m[2]);
  if (!num) return null;
  const depth = orderedDepth(state, line.from + m[1].length);
  if (depth < 2) return null;
  const n = Number(num[1]);
  return (depth === 2 ? alpha(n) : roman(n)) + num[2];
}

/** The glyph a list line's marker is drawn as, or null to leave it alone. */
function listGlyph(m: RegExpExecArray): string | null {
  const task = m[5];
  if (task !== undefined) return task === " " ? "\u2610 " : "\u2611 ";
  // An ordered item's number is its content, so it stays as written.
  if (/\d/.test(m[2])) return null;
  return BULLET;
}
// Emphasis/strong (`*`,`**`,`_`,`__`), strikethrough (`~~`) and inline-code
// (`` ` ``) delimiters.
const MARK_NODES = new Set(["EmphasisMark", "CodeMark", "StrikethroughMark"]);

/** Every line of a `>` quote: the bar down its left, as the read view draws. */
const QUOTE_LINE = Decoration.line({ class: "cm-lp-quote" });

/**
 * A quote that opens with `[!type]` is a callout (lib/markdown/rehype-callouts.ts).
 * Its lines carry the type, so the bar takes the callout's colour, and the
 * `[!type]` itself is drawn as a small coloured tag rather than bare brackets.
 */
const CALLOUT_HEAD_RE = /^\s*(?:>\s*)+(\[!([A-Za-z][\w-]*)\][+-]?)/;
const calloutLines = new Map<string, Decoration>();
function calloutLine(kind: string): Decoration {
  let deco = calloutLines.get(kind);
  if (!deco) {
    deco = Decoration.line({ class: "cm-lp-quote cm-lp-callout", attributes: { "data-callout": kind } });
    calloutLines.set(kind, deco);
  }
  return deco;
}
const CALLOUT_TAG = Decoration.mark({ class: "cm-lp-callout-tag" });
/** Inline code: the read view's chip, kept while the line is being edited. */
const INLINE_CODE = Decoration.mark({ class: "cm-lp-code" });
/** A wiki link's text, drawn as a link once its brackets are hidden. */
const WIKI_LINK = Decoration.mark({ class: "cm-lp-wikilink" });
// `[[target]]` / `[[target|alias]]`, but not an embed (`![[…]]`).
const WIKI = /(?<!!)\[\[([^\]\n]+?)\]\]/g;
// `[^label]`, but not a definition (`[^label]:` starting the line).
const FOOTNOTE_REF = /\[\^([^\]\s]+)\](?!:)/g;
/** `==text==`, no space just inside either `==` (lib/markdown/rehype-highlight-marks.ts). */
const HIGHLIGHT = /(?<![=\\])==(?=[^\s=])(.+?)(?<=[^\s=])==(?!=)/g;
const HIGHLIGHT_MARK = Decoration.mark({ class: "cm-lp-highlight" });
const BLOCK_REF_AT_END = /\s\^[A-Za-z0-9-]+\s*$/;
const BLOCK_ID_MARK = Decoration.mark({ class: "cm-lp-block-id" });

/**
 * An image, in place of its `![alt](address)`. Only for an address the
 * browser can load as written — `http(s)://…` or a path from the site root —
 * which is what the read view would load too; anything else stays as source.
 * A click puts the caret there and shows the source back.
 */
class ImageWidget extends WidgetType {
  constructor(
    private readonly src: string,
    private readonly alt: string,
  ) {
    super();
  }
  eq(other: ImageWidget) {
    return other.src === this.src && other.alt === this.alt;
  }
  toDOM() {
    const img = document.createElement("img");
    img.className = "cm-lp-img";
    img.src = this.src;
    img.alt = this.alt;
    img.loading = "lazy";
    return img;
  }
  ignoreEvent() {
    return false;
  }
}

const LOADABLE = /^(https?:\/\/|\/(?!\/))/i;

/**
 * The leading `---` block, when the note has one the Properties panel can edit.
 *
 * It is metadata, and it is already editable above the text: the icon and the
 * colour have pickers, the rest has the Properties list. Leaving the raw YAML
 * at the top of the editor as well means the first thing in every note is three
 * lines of syntax nobody is meant to type. Hidden on the lines you are not on,
 * like every other marker here — put the caret in it and it comes back, which
 * is what keeps a block the panel cannot parse reachable.
 *
 * Only a block the panel *can* parse is hidden. One it refuses — nested maps,
 * block scalars, comments — stays visible, because the editor is then the only
 * way to reach it.
 */
function frontmatterRange(state: EditorState): { from: number; to: number } | null {
  const head = state.doc.sliceString(0, Math.min(state.doc.length, 4000));
  const m = FRONTMATTER.exec(head);
  if (!m) return null;
  if (!parseFrontmatter(head).editable) return null;
  // Including the newline that closes the block, so the note starts on the
  // first line rather than after a blank one where the YAML used to be.
  return { from: 0, to: Math.min(m[0].length, state.doc.length) };
}

function buildDecorations(view: EditorView): DecorationSet {
  const { state } = view;
  const readOnly = state.readOnly;
  const ranges = state.selection.ranges;
  // Reveal markers on the line being edited (unless read-only).
  const onCursorLine = (from: number, to: number) =>
    !readOnly && ranges.some((r) => r.from <= to && r.to >= from);

  const found: {
    from: number;
    to: number;
    glyph?: string;
    ordered?: string;
    deco?: Decoration;
  }[] = [];
  // Decorations that may overlap the hidden ranges: line classes and marks.
  const lines: { from: number; deco: Decoration }[] = [];
  const marks: { from: number; to: number; deco: Decoration }[] = [];


  for (const { from, to } of view.visibleRanges) {
    // Code blocks in this range. The heading and list markers below are
    // found by pattern, line by line, and a code block's lines match those
    // patterns as readily as any other — so a `- item` or `## title` inside
    // a fence was drawn as a bullet or a heading while being edited, though
    // reading shows it as the text it is. Code is never rendered here.
    const codeBlocks: { from: number; to: number }[] = [];
    syntaxTree(state).iterate({
      from,
      to,
      enter: (node) => {
        if (node.name === "FencedCode" || node.name === "CodeBlock") {
          // Whole lines: an indented block's node starts after the indent,
          // and a fence inside a list item after the item's.
          codeBlocks.push({
            from: state.doc.lineAt(node.from).from,
            to: state.doc.lineAt(node.to).to,
          });
          return false;
        }
      },
    });
    const inCodeBlock = (line: { from: number; to: number }) =>
      codeBlocks.some((b) => line.from >= b.from && line.to <= b.to);

    // Heading markers — scan the lines in this visible range.
    let pos = from;
    while (pos <= to) {
      const line = state.doc.lineAt(pos);
      if (inCodeBlock(line)) {
        pos = line.to + 1;
        continue;
      }
      // A nested ordered item shows its letter on every line, the one being
      // edited too: only the digits are swapped, and Markdown has no other
      // way to write it, so there is nothing for the caret to see by revealing
      // them. Backspace before the text still takes the marker out whole.
      const olist = LIST.exec(line.text);
      // (A task item keeps its box, which covers the marker already.)
      const nested =
        olist && olist[5] === undefined ? nestedOrderedLabel(state, line, olist) : null;
      if (olist && nested) {
        found.push({
          from: line.from + olist[1].length,
          to: line.from + olist[1].length + olist[2].length,
          ordered: nested,
        });
      }
      if (onCursorLine(line.from, line.to)) {
        // The source is back on this line; only a bullet's needs holding to
        // the bullet's width (see BULLET_SOURCE).
        const list = readOnly ? null : LIST.exec(line.text);
        if (list && listGlyph(list) === BULLET) {
          found.push({
            from: line.from + list[1].length,
            to: line.from + list[0].length,
            deco: BULLET_SOURCE,
          });
        }
      } else {
        const heading = HEADING.exec(line.text);
        if (heading) {
          found.push({
            from: line.from,
            to: line.from + heading[1].length + heading[2].length,
          });
        } else {
          const list = LIST.exec(line.text);
          const glyph = list ? listGlyph(list) : null;
          if (list && glyph) {
            // From the end of the indent to the end of the marker (and the task
            // box, when there is one) — the indent itself is what nests.
            found.push({
              from: line.from + list[1].length,
              to: line.from + list[0].length,
              glyph,
            });
          }
        }
      }
      pos = line.to + 1;
    }

    // Marks, quotes, links, images and inline code via the syntax tree.
    const quoteLines = new Set<number>();
    syntaxTree(state).iterate({
      from,
      to,
      enter: (node) => {
        const name = node.name;
        if (name === "Blockquote") {
          // The bar is on every line of the quote, the one being edited too,
          // so the quote keeps its shape while it is written in.
          const first = state.doc.lineAt(node.from).number;
          const last = state.doc.lineAt(node.to).number;
          const head = state.doc.line(first);
          const callout = CALLOUT_HEAD_RE.exec(head.text);
          const deco = callout ? calloutLine(calloutKind(callout[2])) : QUOTE_LINE;
          if (callout) {
            const at = head.from + callout[0].length - callout[1].length;
            marks.push({ from: at, to: at + callout[1].length, deco: CALLOUT_TAG });
          }
          for (let n = first; n <= last; n++) {
            const ln = state.doc.line(n);
            if (ln.from > to || quoteLines.has(ln.from)) continue;
            quoteLines.add(ln.from);
            lines.push({ from: ln.from, deco });
          }
          return;
        }
        if (name === "InlineCode") {
          marks.push({ from: node.from, to: node.to, deco: INLINE_CODE });
          // Its backticks are CodeMark children, hidden below.
          return;
        }
        const line = state.doc.lineAt(node.from);
        const editing = onCursorLine(line.from, line.to);
        if (MARK_NODES.has(name)) {
          if (!editing) found.push({ from: node.from, to: node.to });
          return;
        }
        if (name === "QuoteMark") {
          if (editing) return;
          // The `>` and the one space after it.
          const after = state.doc.sliceString(node.to, node.to + 1);
          found.push({ from: node.from, to: node.to + (after === " " ? 1 : 0) });
          return;
        }
        if (name === "Image") {
          if (editing) return false;
          const text = state.doc.sliceString(node.from, node.to);
          const m = /^!\[([^\]]*)\]\(\s*<?([^\s)>]+)>?(?:\s+"[^"]*")?\s*\)$/.exec(text);
          if (m && LOADABLE.test(m[2])) {
            found.push({ from: node.from, to: node.to, deco: Decoration.replace({ widget: new ImageWidget(m[2], m[1]) }) });
          }
          return false;
        }
        if (name === "Link") {
          if (editing) return false;
          const text = state.doc.sliceString(node.from, node.to);
          // An inline link `[text](address)` or a reference `[text][label]`:
          // the text stays, its brackets and what follows them go.
          const close = text.lastIndexOf("](") >= 0 ? text.lastIndexOf("](") : text.lastIndexOf("][");
          if (!text.startsWith("[") || close <= 0) return false;
          found.push({ from: node.from, to: node.from + 1 });
          found.push({ from: node.from + close, to: node.to });
          return;
        }
      },
    });

    // Wiki links, footnote references and `==highlights==`, which the
    // Markdown parser does not know: by pattern, line by line, outside code.
    let at = from;
    while (at <= to) {
      const line = state.doc.lineAt(at);
      at = line.to + 1;
      if (!line.text.includes("[") && !line.text.includes("==") && !line.text.includes("^")) continue;
      const editing = onCursorLine(line.from, line.to);
      const inCode = (pos: number) => {
        const n = syntaxTree(state).resolveInner(pos, 1);
        for (let c: typeof n | null = n; c; c = c.parent) {
          if (c.name === "InlineCode" || c.name === "FencedCode" || c.name === "CodeBlock") return true;
        }
        return false;
      };
      for (const m of line.text.matchAll(WIKI)) {
        const start = line.from + (m.index ?? 0);
        const end = start + m[0].length;
        if (inCode(start)) continue;
        const inner = m[1];
        const pipe = inner.indexOf("|");
        const textFrom = start + 2 + (pipe >= 0 ? pipe + 1 : 0);
        const textTo = end - 2;
        if (textTo <= textFrom) continue;
        marks.push({ from: textFrom, to: textTo, deco: WIKI_LINK });
        if (editing) continue;
        found.push({ from: start, to: textFrom });
        found.push({ from: textTo, to: end });
      }
      // A block's `^id` (lib/markdown/block-refs.ts): kept, but quiet.
      const ref = BLOCK_REF_AT_END.exec(line.text);
      if (ref && !inCode(line.from + (ref.index ?? 0))) {
        const start = line.from + line.text.length - ref[0].trimStart().length;
        marks.push({ from: start, to: line.to, deco: BLOCK_ID_MARK });
      }
      // `==highlight==` (Obsidian): the words marked on every line, the
      // `==` hidden except on the line being edited.
      for (const m of line.text.matchAll(HIGHLIGHT)) {
        const start = line.from + (m.index ?? 0);
        const end = start + m[0].length;
        if (inCode(start) || inCode(end - 1)) continue;
        marks.push({ from: start + 2, to: end - 2, deco: HIGHLIGHT_MARK });
        if (editing) continue;
        found.push({ from: start, to: start + 2 });
        found.push({ from: end - 2, to: end });
      }
      if (editing) continue;
      for (const m of line.text.matchAll(FOOTNOTE_REF)) {
        const start = line.from + (m.index ?? 0);
        if (start === line.from && line.text.slice(m[0].length).startsWith(":")) continue;
        if (inCode(start)) continue;
        // Only the caret goes: the reference keeps its own marks and its
        // click (lib/markdown/footnotes.ts), raised by CSS, so it reads as
        // `[1]` the way the read view prints it.
        found.push({ from: start + 1, to: start + 2 });
      }
    }
  }

  found.sort((a, b) => a.from - b.from || a.to - b.to);
  const out: Range<Decoration>[] = [];
  let last = -1;
  for (const r of found) {
    if (r.to <= r.from || r.from < last) continue; // skip overlaps / empties
    out.push(
      (
        r.deco ??
        (r.ordered !== undefined
          ? Decoration.replace({ widget: new OrderedMarkWidget(r.ordered) })
          : r.glyph === undefined
            ? HIDE
            : Decoration.replace({ widget: new ListMarkWidget(r.glyph) }))
      ).range(r.from, r.to),
    );
    last = r.to;
  }
  for (const l of lines) out.push(l.deco.range(l.from));
  for (const m of marks) if (m.to > m.from) out.push(m.deco.range(m.from, m.to));
  // Sorted by the set itself: line classes, marks and replacements share
  // positions, and each kind has its own place in the order.
  return Decoration.set(out, true);
}

const livePreviewPlugin = ViewPlugin.fromClass(
  class {
    decorations: DecorationSet;
    constructor(view: EditorView) {
      this.decorations = buildDecorations(view);
    }
    update(u: ViewUpdate) {
      if (u.docChanged || u.selectionSet || u.viewportChanged) {
        this.decorations = buildDecorations(u.view);
      }
    }
  },
  { decorations: (v) => v.decorations },
);

/**
 * The frontmatter block's own extension, and a StateField rather than part of
 * the plugin above: CodeMirror refuses a decoration that replaces a line break
 * when it comes from a view plugin ("Decorations that replace line breaks may
 * not be specified via plugins") — it has to be known before the viewport is
 * measured, because it changes how many lines there are to measure. Everything
 * else here is within one line, which is why they could share until now.
 */
const frontmatterField = StateField.define<DecorationSet>({
  create: (state) => frontmatterDecoration(state),
  update: (value, tr) =>
    tr.docChanged || tr.selection ? frontmatterDecoration(tr.state) : value,
  provide: (f) => EditorView.decorations.from(f),
});

function frontmatterDecoration(state: EditorState): DecorationSet {
  const range = frontmatterRange(state);
  if (!range || range.to <= range.from) return Decoration.none;
  // Revealed while the caret is in it, like every other marker here. The editor
  // starts the caret after the block (markdown-editor.tsx), so opening a note
  // does not reveal it.
  // Exclusive at the end: the caret starts at exactly `range.to`, the first
  // character of the body, and a caret resting there is after the block rather
  // than in it. Inclusive, opening a note revealed the YAML every time.
  const inside = state.selection.ranges.some(
    (r) => r.from < range.to && r.to >= range.from,
  );
  if (inside && !state.readOnly) return Decoration.none;
  const builder = new RangeSetBuilder<Decoration>();
  builder.add(range.from, range.to, HIDE);
  return builder.finish();
}

export function livePreview(): Extension {
  return [frontmatterField, livePreviewPlugin];
}
