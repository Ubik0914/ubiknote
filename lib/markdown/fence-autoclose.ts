// Typing ``` on an empty line opens a code block whole: the closing fence
// is written below, and the caret lands on the empty line between them,
// where the code goes.
//
//   ```|        →   ```
//                   |
//                   ```
//
// Only where the third backtick *opens* a block. The same keystroke also
// closes one (the caret is inside an open fence) and retypes the opener of a
// block that is already there (a lone fence below would pair with it); both
// are left as plain typing, or a second closing fence would be written.

import type { EditorState, TransactionSpec } from "@codemirror/state";
import { EditorView } from "@codemirror/view";

/** A fence marker line: up to three spaces, then ``` or ~~~ (or longer). */
const FENCE = /^ {0,3}(`{3,}|~{3,})(.*)$/;

type Open = { char: string; length: number } | null;

/** Steps one line through fence pairing: an opener, its closer, or neither. */
function step(open: Open, text: string): Open {
  const m = FENCE.exec(text);
  if (!m) return open;
  const marker = m[1];
  if (!open) {
    // A backtick fence's info string may not contain a backtick.
    if (marker[0] === "`" && m[2].includes("`")) return null;
    return { char: marker[0], length: marker.length };
  }
  // A closer: the same character, at least as long, and nothing after it.
  if (marker[0] === open.char && marker.length >= open.length && m[2].trim() === "") {
    return null;
  }
  return open;
}

/**
 * The transaction that opens a code block for the backtick being typed at
 * `from`, or null when this keystroke should stay plain typing.
 */
export function fenceExpansion(
  state: EditorState,
  from: number,
  to: number,
  text: string,
): TransactionSpec | null {
  if (text !== "`" || from !== to) return null;
  const line = state.doc.lineAt(from);
  const before = line.text.slice(0, from - line.from);
  const after = line.text.slice(from - line.from);
  const m = /^( {0,3})``$/.exec(before);
  if (!m || after.trim() !== "") return null;

  // Inside an open fence, this backtick closes it.
  let open: Open = null;
  for (let n = 1; n < line.number; n++) open = step(open, state.doc.line(n).text);
  if (open) return null;

  // A fence below that nothing above it pairs: this is the opener of a block
  // that is already there, being typed back in.
  let below: Open = null;
  for (let n = line.number + 1; n <= state.doc.lines; n++) {
    below = step(below, state.doc.line(n).text);
  }
  if (below) return null;

  const indent = m[1];
  return {
    changes: { from, to: line.to, insert: `\`\n${indent}\n${indent}\`\`\`` },
    selection: { anchor: from + 2 + indent.length },
    scrollIntoView: true,
    userEvent: "input.type",
  };
}

/** The editor extension: plain typing elsewhere, a whole block for ```. */
export function fenceAutoclose() {
  return EditorView.inputHandler.of((view, from, to, text) => {
    const spec = fenceExpansion(view.state, from, to, text);
    if (!spec) return false;
    view.dispatch(spec);
    return true;
  });
}
