// Per-line heading styling for the editor.
//
// Headings used to be sized by an inline HighlightStyle on the *content* span
// only (`t.heading3 { font-size: 1.25em }`). That left the `#` markers at the
// base size and let a wrapped heading inherit the body line-height, so a line's
// height depended on which inline spans it held — headings drifted out of step
// with the block gutter and each other.
//
// Instead, tag the whole heading *line* with a class (`cm-h1`…`cm-h6`) and set
// its size/line-height explicitly in CSS (see `.cm-line.cm-h*` in globals.css).
// The marker, the text, and any wrapped continuation then share one size and
// one line-height, so every heading line has a predictable, uniform height.

import { syntaxTree } from "@codemirror/language";
import { RangeSetBuilder, type Extension } from "@codemirror/state";
import {
  Decoration,
  type DecorationSet,
  EditorView,
  ViewPlugin,
  type ViewUpdate,
} from "@codemirror/view";

// ATXHeading1…6 and SetextHeading1…2 (the trailing digit is the level).
const HEADING_NODE = /^(?:ATX|Setext)Heading([1-6])$/;

// One reusable line decoration per level; `cm-heading` carries shared rules.
const LINE_DECOS = [1, 2, 3, 4, 5, 6].map((n) =>
  Decoration.line({ class: `cm-heading cm-h${n}` }),
);

function build(view: EditorView): DecorationSet {
  const { state } = view;
  const found: { from: number; level: number }[] = [];
  const seen = new Set<number>();

  for (const { from, to } of view.visibleRanges) {
    syntaxTree(state).iterate({
      from,
      to,
      enter: (node) => {
        const m = HEADING_NODE.exec(node.name);
        if (!m) return;
        const lineStart = state.doc.lineAt(node.from).from;
        if (seen.has(lineStart)) return;
        seen.add(lineStart);
        found.push({ from: lineStart, level: Number(m[1]) });
      },
    });
  }

  // Line decorations must be added at line starts in ascending order.
  found.sort((a, b) => a.from - b.from);
  const builder = new RangeSetBuilder<Decoration>();
  for (const f of found) builder.add(f.from, f.from, LINE_DECOS[f.level - 1]);
  return builder.finish();
}

const headingLinesPlugin = ViewPlugin.fromClass(
  class {
    decorations: DecorationSet;
    constructor(view: EditorView) {
      this.decorations = build(view);
    }
    update(u: ViewUpdate) {
      // Heading lines depend only on the document and which lines are visible,
      // not on the cursor — so no need to rebuild on selection changes.
      if (u.docChanged || u.viewportChanged) this.decorations = build(u.view);
    }
  },
  { decorations: (v) => v.decorations },
);

export function headingLines(): Extension {
  return headingLinesPlugin;
}
