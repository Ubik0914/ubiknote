// Tighten blank lines in the editor. Each empty source line is its own block
// (so it keeps a gutter handle and stays editable), but at the full body
// line-height an empty line opens as much vertical space as a line of text —
// too much for what is only a paragraph separator. Tag every top-level blank
// line so CSS (`.cm-line.cm-blank-line`) can give it a shorter height.
//
// Blank lines inside a fenced code block are left alone: there they're real
// content, not a separator, so they keep the normal line height.

import { RangeSetBuilder, type Extension } from "@codemirror/state";
import {
  Decoration,
  type DecorationSet,
  EditorView,
  ViewPlugin,
  type ViewUpdate,
} from "@codemirror/view";

const BLANK = Decoration.line({ class: "cm-blank-line" });
const FENCE = /^ {0,3}(```+|~~~+)/;

function build(view: EditorView): DecorationSet {
  const { doc } = view.state;
  const builder = new RangeSetBuilder<Decoration>();
  let fence = ""; // the open fence marker (``` / ~~~) while inside a code block
  for (let i = 1; i <= doc.lines; i += 1) {
    const line = doc.line(i);
    const marker = FENCE.exec(line.text)?.[1];
    if (fence) {
      // A same-family fence marker closes the block; its lines stay untouched.
      if (marker && marker[0] === fence[0]) fence = "";
      continue;
    }
    if (marker) {
      fence = marker;
      continue;
    }
    if (line.text.trim() === "") builder.add(line.from, line.from, BLANK);
  }
  return builder.finish();
}

const blankLinesPlugin = ViewPlugin.fromClass(
  class {
    decorations: DecorationSet;
    constructor(view: EditorView) {
      this.decorations = build(view);
    }
    update(u: ViewUpdate) {
      if (u.docChanged) this.decorations = build(u.view);
    }
  },
  { decorations: (v) => v.decorations },
);

export function blankLines(): Extension {
  return blankLinesPlugin;
}
