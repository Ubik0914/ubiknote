// Rendered fenced-code and horizontal-rule widgets for the editor, mirroring
// the read view (MarkdownView): a closed ``` block shows as a highlighted
// <pre> and a --- line as an <hr>, both styled by the same `websidian-prose`
// CSS the view uses — so long code lines scroll inside the block's own
// overflow-x box instead of widening the page. Moving the caret into a block
// (or clicking it) reveals the raw source, Obsidian-style, exactly like the
// table widgets (table-widget.ts) this follows.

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
import katex from "katex";
import { common, createLowlight } from "lowlight";

import { SANDBOX_FENCES } from "@/lib/markdown/html-sandbox";
import { loadMermaid, nextMermaidId } from "@/lib/markdown/mermaid-loader";

// Same engine + grammar set as the view's rehype-highlight, so a fence gets
// identical hljs-* tokens (themed in globals.css) in both modes.
const lowlight = createLowlight(common);

/** A widget-renderable block; `start`/`end` are 0-based inclusive line indexes. */
export type FenceBlock =
  | { type: "code"; start: number; end: number; lang: string | null; code: string }
  | { type: "hr"; start: number; end: number }
  /** A `$$ … $$` display-math block. */
  | { type: "math"; start: number; end: number; tex: string };

// Fence languages MarkdownView turns into something that isn't code. They stay
// raw source in the editor so the text behind them is always reachable —
// except Mermaid, which the editor draws too (DR-14): a diagram is the one
// fence whose source says little about what it will look like.
const RENDERED_ELSEWHERE = new Set([
  "drawio",
  "embed",
  "bookmark",
  // A query: written and edited as text, drawn as its result while reading.
  "dataview",
  // A database view: its settings are text, its rows are the notes.
  "base",
  "database",
  ...SANDBOX_FENCES,
]);

const FENCE_OPEN = /^ {0,3}(`{3,}|~{3,})[ \t]*(.*)$/;
const FENCE_CLOSE = /^ {0,3}(`{3,}|~{3,})[ \t]*$/;
const HR_LINE = /^ {0,3}(?:(?:-[ \t]*){3,}|(?:_[ \t]*){3,}|(?:\*[ \t]*){3,})$/;

/** Scan `lines` for closed code fences and horizontal rules. */
export function fenceBlocks(lines: string[]): FenceBlock[] {
  const out: FenceBlock[] = [];
  let i = 0;
  // YAML frontmatter: its opening/closing --- are delimiters, not rules.
  if (lines[0] === "---") {
    let close = -1;
    for (let j = 1; j < lines.length; j++) {
      if (/^(?:---|\.\.\.)[ \t]*$/.test(lines[j])) {
        close = j;
        break;
      }
    }
    if (close !== -1) i = close + 1;
  }
  for (; i < lines.length; i++) {
    const open = FENCE_OPEN.exec(lines[i]);
    if (open) {
      const marker = open[1];
      const info = open[2].trim();
      // CommonMark: a backtick fence's info string cannot contain backticks
      // (that line is inline code, not a fence).
      if (marker[0] === "`" && info.includes("`")) continue;
      let close = -1;
      for (let j = i + 1; j < lines.length; j++) {
        const m = FENCE_CLOSE.exec(lines[j]);
        if (m && m[1][0] === marker[0] && m[1].length >= marker.length) {
          close = j;
          break;
        }
      }
      // An unclosed fence runs to the end of the doc (CommonMark) — the user
      // is mid-typing, so everything from here stays raw source.
      if (close === -1) break;
      out.push({
        type: "code",
        start: i,
        end: close,
        lang: info ? info.split(/\s+/)[0].toLowerCase() : null,
        code: lines.slice(i + 1, close).join("\n"),
      });
      i = close;
      continue;
    }
    // A --- right under text is a setext heading underline, not a rule; only
    // take lines that start their own block.
    if (HR_LINE.test(lines[i]) && (i === 0 || lines[i - 1].trim() === "")) {
      out.push({ type: "hr", start: i, end: i });
    }
  }
  return out;
}

const MATH_ONE_LINE = /^ {0,3}\$\$(.+)\$\$[ \t]*$/;
const MATH_DELIM = /^ {0,3}\$\$[ \t]*$/;

/**
 * `$$ … $$` display-math blocks outside code fences: either one line
 * (`$$x^2$$`) or `$$` on its own line, the formula, and a closing `$$`.
 * An unclosed `$$` is left alone, as the reading view leaves it.
 */
export function mathBlocks(lines: string[], fences: FenceBlock[] = fenceBlocks(lines)): FenceBlock[] {
  const inFence = new Set<number>();
  for (const f of fences) if (f.type === "code") for (let k = f.start; k <= f.end; k++) inFence.add(k);
  const out: FenceBlock[] = [];
  for (let i = 0; i < lines.length; i++) {
    if (inFence.has(i)) continue;
    const one = MATH_ONE_LINE.exec(lines[i]);
    if (one && one[1].trim()) {
      out.push({ type: "math", start: i, end: i, tex: one[1].trim() });
      continue;
    }
    if (!MATH_DELIM.test(lines[i])) continue;
    let close = -1;
    for (let k = i + 1; k < lines.length && !inFence.has(k); k++) {
      if (MATH_DELIM.test(lines[k])) {
        close = k;
        break;
      }
    }
    if (close === -1) continue;
    const tex = lines.slice(i + 1, close).join("\n").trim();
    if (tex) out.push({ type: "math", start: i, end: close, tex });
    i = close;
  }
  return out;
}

function linesOf(doc: Text): string[] {
  const out: string[] = [];
  for (let i = 1; i <= doc.lines; i++) out.push(doc.line(i).text);
  return out;
}

// Put the caret at `pos`, revealing the block's raw source.
function revealAt(view: EditorView, pos: number) {
  view.dispatch({ selection: { anchor: pos }, scrollIntoView: true });
  view.focus();
}

// Minimal hast (lowlight output) → DOM. Only text and element nodes with
// class lists appear in highlight results.
type HastNode = {
  type: string;
  value?: string;
  tagName?: string;
  properties?: { className?: unknown };
  children?: HastNode[];
};

function appendHast(parent: HTMLElement, nodes: HastNode[]) {
  for (const n of nodes) {
    if (n.type === "text") {
      parent.appendChild(document.createTextNode(n.value ?? ""));
    } else if (n.type === "element" && n.tagName) {
      const el = document.createElement(n.tagName);
      const cls = n.properties?.className;
      if (Array.isArray(cls)) el.className = cls.join(" ");
      appendHast(el, n.children ?? []);
      parent.appendChild(el);
    }
  }
}

class HrWidget extends WidgetType {
  /** 1-based document line of the --- source. */
  constructor(readonly line: number) {
    super();
  }

  eq(other: HrWidget): boolean {
    return other.line === this.line;
  }

  toDOM(view: EditorView): HTMLElement {
    const wrap = document.createElement("div");
    // websidian-prose scopes the read view's hr styling onto the widget.
    wrap.className = "cm-lp cm-lp-hr websidian-prose";
    wrap.contentEditable = "false";
    wrap.appendChild(document.createElement("hr"));
    wrap.addEventListener("mousedown", (e) => {
      e.preventDefault();
      const doc = view.state.doc;
      revealAt(view, doc.line(Math.min(this.line, doc.lines)).from);
    });
    return wrap;
  }

  ignoreEvent(): boolean {
    return true;
  }
}

class CodeWidget extends WidgetType {
  constructor(
    /** 1-based document line of the opening fence. */
    readonly startLine: number,
    /** 1-based document line of the closing fence. */
    readonly endLine: number,
    readonly lang: string | null,
    readonly code: string,
  ) {
    super();
  }

  eq(other: CodeWidget): boolean {
    return (
      other.startLine === this.startLine &&
      other.lang === this.lang &&
      other.code === this.code
    );
  }

  toDOM(view: EditorView): HTMLElement {
    const wrap = document.createElement("div");
    // websidian-prose scopes the read view's pre/hljs styling onto the widget;
    // `.websidian-prose pre` supplies the overflow-x box for long lines.
    wrap.className = "cm-lp cm-lp-fence websidian-prose";
    wrap.contentEditable = "false";
    const pre = document.createElement("pre");
    const code = document.createElement("code");
    if (this.lang && lowlight.registered(this.lang)) {
      code.className = `hljs language-${this.lang}`;
      try {
        const tree = lowlight.highlight(this.lang, this.code) as {
          children: HastNode[];
        };
        appendHast(code, tree.children);
      } catch {
        code.textContent = this.code;
      }
    } else {
      code.className = "hljs";
      code.textContent = this.code;
    }
    pre.appendChild(code);
    wrap.appendChild(pre);

    // Click → caret on the corresponding source line (revealing the fence).
    // The <code> renders one source line per text line, so the vertical
    // offset inside it maps straight to a line index.
    wrap.addEventListener("mousedown", (e) => {
      e.preventDefault();
      const rect = code.getBoundingClientRect();
      const lineHeight = parseFloat(getComputedStyle(code).lineHeight) || 24;
      const idx = Math.floor((e.clientY - rect.top) / lineHeight);
      const contentLines = this.endLine - this.startLine - 1;
      const doc = view.state.doc;
      const target =
        contentLines <= 0
          ? this.startLine
          : this.startLine + 1 + Math.min(Math.max(idx, 0), contentLines - 1);
      revealAt(view, doc.line(Math.min(target, doc.lines)).to);
    });
    return wrap;
  }

  ignoreEvent(): boolean {
    return true;
  }
}

/** A click anywhere on a preview puts the caret on its first source line. */
function revealOnMouseDown(wrap: HTMLElement, view: EditorView, line: number) {
  wrap.addEventListener("mousedown", (e) => {
    e.preventDefault();
    const doc = view.state.doc;
    revealAt(view, doc.line(Math.min(line, doc.lines)).to);
  });
}

/** A ```mermaid block, drawn as its diagram until the caret goes in. */
class MermaidWidget extends WidgetType {
  constructor(
    readonly startLine: number,
    readonly chart: string,
  ) {
    super();
  }

  eq(other: MermaidWidget): boolean {
    return other.startLine === this.startLine && other.chart === this.chart;
  }

  toDOM(view: EditorView): HTMLElement {
    const wrap = document.createElement("div");
    wrap.className = "cm-lp cm-lp-diagram";
    wrap.contentEditable = "false";
    wrap.setAttribute("data-preview", "mermaid");
    const status = document.createElement("div");
    status.className = "cm-lp-diagram-status";
    status.textContent = "…";
    wrap.appendChild(status);
    loadMermaid()
      .then((m) => m.render(nextMermaidId(), this.chart))
      .then(({ svg }) => {
        // mermaid's own output at securityLevel "strict", as the reading view
        // inserts it (components/mermaid.tsx).
        wrap.innerHTML = svg;
        view.requestMeasure();
      })
      .catch((e: unknown) => {
        status.className = "cm-lp-diagram-error";
        status.textContent = `Mermaid error: ${e instanceof Error ? e.message : String(e)}`;
        view.requestMeasure();
      });
    revealOnMouseDown(wrap, view, this.startLine + 1);
    return wrap;
  }

  ignoreEvent(): boolean {
    return true;
  }
}

/** A `$$ … $$` block, typeset with KaTeX until the caret goes in. */
class MathWidget extends WidgetType {
  constructor(
    readonly startLine: number,
    readonly tex: string,
  ) {
    super();
  }

  eq(other: MathWidget): boolean {
    return other.startLine === this.startLine && other.tex === this.tex;
  }

  toDOM(view: EditorView): HTMLElement {
    const wrap = document.createElement("div");
    wrap.className = "cm-lp cm-lp-math";
    wrap.contentEditable = "false";
    wrap.setAttribute("data-preview", "math");
    // throwOnError: false draws a formula it cannot parse in red, with the
    // source, as rehype-katex does in the reading view. KaTeX's output is its
    // own markup built from the formula; `trust` stays off, so \href and
    // \includegraphics are not honoured.
    wrap.innerHTML = katex.renderToString(this.tex, { displayMode: true, throwOnError: false });
    revealOnMouseDown(wrap, view, this.startLine);
    return wrap;
  }

  ignoreEvent(): boolean {
    return true;
  }
}

export function buildFenceDecorations(state: EditorState): DecorationSet {
  const lines = linesOf(state.doc);
  const ranges = state.selection.ranges;
  const builder = new RangeSetBuilder<Decoration>();
  const fences = fenceBlocks(lines);
  const blocks = [...fences, ...mathBlocks(lines, fences)].sort((a, c) => a.start - c.start);
  for (const b of blocks) {
    // The view renders these as something other than code — a player, a link
    // card, a query's result — so keep them as source here rather than
    // showing a misleading plain code box.
    if (b.type === "code" && b.lang !== null && RENDERED_ELSEWHERE.has(b.lang))
      continue;
    const fromLine = state.doc.line(b.start + 1);
    const toLine = state.doc.line(b.end + 1);
    // The caret inside the block reveals its source (same rule as tables).
    if (ranges.some((r) => r.from <= toLine.to && r.to >= fromLine.from)) continue;
    const widget =
      b.type === "math"
        ? new MathWidget(b.start + 1, b.tex)
        : b.type === "hr"
          ? new HrWidget(b.start + 1)
          : b.lang === "mermaid"
            ? new MermaidWidget(b.start + 1, b.code)
            : new CodeWidget(b.start + 1, b.end + 1, b.lang, b.code);
    builder.add(
      fromLine.from,
      toLine.to,
      Decoration.replace({ widget, block: true }),
    );
  }
  return builder.finish();
}

// A leaf text run from a lowlight hast tree, with its ancestor `hljs-*`
// classes already flattened into one space-joined class list — mirrors what
// CodeWidget renders as nested <span>s, just as a single mark decoration per
// run instead of a DOM tree.
type HighlightRun = { from: number; to: number; cls: string };

function collectHighlightRuns(
  nodes: HastNode[],
  classes: string[],
  cursor: { pos: number },
  out: HighlightRun[],
): void {
  for (const n of nodes) {
    if (n.type === "text") {
      const len = n.value?.length ?? 0;
      if (len === 0) continue;
      if (classes.length > 0) {
        out.push({ from: cursor.pos, to: cursor.pos + len, cls: classes.join(" ") });
      }
      cursor.pos += len;
    } else if (n.type === "element" && n.tagName) {
      const cls = n.properties?.className;
      const next = Array.isArray(cls) ? [...classes, ...(cls as string[])] : classes;
      collectHighlightRuns(n.children ?? [], next, cursor, out);
    }
  }
}

/** Token ranges (offsets into `code`) for a fence whose language is registered. */
function highlightRuns(lang: string | null, code: string): HighlightRun[] {
  if (!lang || !lowlight.registered(lang)) return [];
  try {
    const tree = lowlight.highlight(lang, code) as { children: HastNode[] };
    const out: HighlightRun[] = [];
    collectHighlightRuns(tree.children, [], { pos: 0 }, out);
    return out;
  } catch {
    return [];
  }
}

// Applied to every line of a fence revealed for editing (marker lines
// included) — keeps the code-block background while the raw source is shown,
// same idea as table-widget.ts's `cm-table-src`. The two marker lines get a
// class of their own: they stand in for the rendered block's top and bottom
// padding, so the code between them stays where the widget drew it (see
// `.cm-fence-open` in globals.css).
const FENCE_SRC_LINE = Decoration.line({ class: "cm-fence-src" });
const FENCE_OPEN_LINE = Decoration.line({ class: "cm-fence-src cm-fence-open" });
const FENCE_CLOSE_LINE = Decoration.line({ class: "cm-fence-src cm-fence-close" });

/**
 * Syntax-highlight a fence's raw source in place while the caret is inside
 * it, instead of leaving it as plain text once `buildFenceDecorations` steps
 * aside for editing. The lines stay ordinary, directly-editable document
 * text — only inline `hljs-*` mark decorations (plus a line class for the
 * background) are layered on top, so typing works exactly as it would
 * without this extension.
 */
export function buildFenceEditingDecorations(state: EditorState): DecorationSet {
  const lines = linesOf(state.doc);
  const ranges = state.selection.ranges;
  const items: { from: number; to: number; deco: Decoration }[] = [];

  for (const b of fenceBlocks(lines)) {
    if (b.type !== "code") continue;
    if (b.lang !== null && (RENDERED_ELSEWHERE.has(b.lang) || b.lang === "mermaid")) continue;
    const fromLine = state.doc.line(b.start + 1);
    const toLine = state.doc.line(b.end + 1);
    const cursorInside = ranges.some(
      (r) => r.from <= toLine.to && r.to >= fromLine.from,
    );
    if (!cursorInside) continue;

    for (let ln = b.start + 1; ln <= b.end + 1; ln++) {
      const line = state.doc.line(ln);
      const deco =
        ln === b.start + 1 ? FENCE_OPEN_LINE : ln === b.end + 1 ? FENCE_CLOSE_LINE : FENCE_SRC_LINE;
      items.push({ from: line.from, to: line.from, deco });
    }

    if (b.end - b.start <= 1) continue; // no content lines
    const base = state.doc.line(b.start + 2).from;
    for (const run of highlightRuns(b.lang, b.code)) {
      if (run.to <= run.from) continue;
      items.push({
        from: base + run.from,
        to: base + run.to,
        deco: Decoration.mark({ class: run.cls }),
      });
    }
  }

  // Sort by position, then shortest-first so a zero-length line decoration
  // sorts before a mark decoration starting at the same offset — the order
  // RangeSetBuilder requires.
  items.sort((a, c) => a.from - c.from || (a.to - a.from) - (c.to - c.from));
  const builder = new RangeSetBuilder<Decoration>();
  for (const it of items) builder.add(it.from, it.to, it.deco);
  return builder.finish();
}

// Block widgets must be provided from the state, not a view plugin.
const fenceField = StateField.define<DecorationSet>({
  create(state) {
    return buildFenceDecorations(state);
  },
  update(deco, tr) {
    if (tr.docChanged || tr.selection) return buildFenceDecorations(tr.state);
    return deco;
  },
  provide: (field) => EditorView.decorations.from(field),
});

// Separate field (rather than folded into fenceField) because these are
// plain mark/line decorations over live editable text, not block-replace
// widgets — mixing the two kinds in one RangeSet isn't necessary and keeping
// them apart keeps buildFenceDecorations' atomic-range use simple.
const fenceEditingField = StateField.define<DecorationSet>({
  create(state) {
    return buildFenceEditingDecorations(state);
  },
  update(deco, tr) {
    if (tr.docChanged || tr.selection) return buildFenceEditingDecorations(tr.state);
    return deco;
  },
  provide: (field) => EditorView.decorations.from(field),
});

export function fenceWidgets(): Extension {
  return [
    fenceField,
    fenceEditingField,
    // Treat each rendered fence/rule as atomic so a horizontal move / click
    // skips over it cleanly instead of dropping the caret inside and drifting
    // (#308). Vertical (↑/↓) motion still steps *into* a block line by line —
    // the line-motion keymap (lib/markdown/line-motion.ts) enters a would-be-
    // skipped block by an explicit selection, which reveals its source.
    EditorView.atomicRanges.of((view) => view.state.field(fenceField)),
  ];
}
