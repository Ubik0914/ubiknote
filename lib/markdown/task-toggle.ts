// Ticking a task box in the read view: one character of the Markdown source.
//
// The read view draws `- [ ] text` as a checkbox. Clicking it changes the
// `[ ]` to `[x]` (or back) on that one line and nothing else — no reformat of
// the list, no touching the text after the box — so the commit it ends up in
// is a one-character diff that merges cleanly with anything else.
//
// The line comes from the rendered `<li data-line>` (components/markdown-view.tsx),
// which is the line react-markdown parsed the item from. The read view renders
// the same text the editor holds, line for line, so it names the right line;
// but rather than trust that, this checks that the line really is a task item
// and does nothing when it is not. A stale or wrong line number becomes a
// click that does nothing, never an edit somewhere else in the note.

/** A list item with a task box: indent, marker, space(s), `[ ]` / `[x]`. */
const TASK_RE = /^(\s*(?:>\s*)*(?:[-*+]|\d+[.)])\s+\[)([ xX])(\])/;

/**
 * The text with the task box on `line` (1-based) set to `checked`; the same
 * text when the box is already in that state; null when that line is not a
 * task item. The one implementation: the read view's boxes and the MCP
 * connector's `complete_task` (lib/workspace/tasks.ts) both come here.
 */
export function toggleTaskLine(text: string, line: number, checked: boolean): string | null {
  if (!Number.isInteger(line) || line < 1) return null;
  // Walk to the line without splitting the whole note, and keep its own line
  // ending (CRLF notes stay CRLF).
  let start = 0;
  for (let n = 1; n < line; n++) {
    const nl = text.indexOf("\n", start);
    if (nl === -1) return null;
    start = nl + 1;
  }
  const nl = text.indexOf("\n", start);
  const end = nl === -1 ? text.length : nl;
  const row = text.slice(start, end);
  const m = TASK_RE.exec(row);
  if (!m) return null;
  const isChecked = m[2] !== " ";
  if (isChecked === checked) return text;
  const at = start + m[1].length;
  return text.slice(0, at) + (checked ? "x" : " ") + text.slice(at + 1);
}
