// Dirty-state comparison for the note editor.
//
// The editor is a document-state system, not just a UI: a note is "dirty" only
// when its Markdown *body* differs from the last successfully saved body. Focus
// changes, cursor moves, selection changes, preview/outline/backlink rebuilds,
// and Git status must never make a note dirty.
//
// CodeMirror stores its document with `\n` line endings and emits `\n` from
// `doc.toString()`, regardless of the line endings in the text it was loaded
// with. A file fetched from GitHub with CRLF (`\r\n`) would therefore read as
// "changed" the instant it loads — the editor's buffer is LF while the
// last-saved body is still CRLF — even though the user typed nothing. That is a
// representational difference, not an edit, so dirty comparison normalizes line
// endings on both sides before comparing.

/** Normalize line endings (CRLF/CR → LF) so representational differences that
 * the editor introduces on load don't count as edits. */
export function normalizeEditorText(text: string): string {
  return text.replace(/\r\n?/g, "\n");
}

/** True only when the current editor body differs from the last-saved body in
 * a way the user actually caused (a real content change), ignoring line-ending
 * normalization the editor applies on load. */
export function isBodyDirty(currentText: string, lastSavedText: string): boolean {
  return normalizeEditorText(currentText) !== normalizeEditorText(lastSavedText);
}
