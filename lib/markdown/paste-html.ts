// Turn rich clipboard content into Markdown on paste. When the clipboard has
// an HTML flavour (from Notion, Google Docs, web pages, …) we convert it to
// Markdown and insert that instead of the plain-text fallback — so a pasted
// table stays a table, a heading stays a heading, etc. Plain-text pastes, and
// pastes inside a fenced code block, fall through to CodeMirror's default.

import type { Extension } from "@codemirror/state";
import { EditorView } from "@codemirror/view";

import { htmlToMarkdown } from "@/lib/markdown/html-to-md";

// True when 1-based `lineNumber` sits inside a ``` / ~~~ fenced code block.
function insideFence(doc: string, lineNumber: number): boolean {
  const lines = doc.split("\n");
  let open = false;
  let marker = "";
  for (let i = 0; i < lineNumber - 1 && i < lines.length; i++) {
    const m = /^(```+|~~~+)/.exec(lines[i].trim());
    if (!m) continue;
    if (!open) {
      open = true;
      marker = m[1][0];
    } else if (m[1][0] === marker) {
      open = false;
    }
  }
  return open;
}

export function pasteHtmlToMarkdown(): Extension {
  return EditorView.domEventHandlers({
    paste(event, view) {
      const data = event.clipboardData;
      if (!data) return false;
      const html = data.getData("text/html");
      if (!html) return false; // plain text — let CodeMirror handle it

      const lineNumber = view.state.doc.lineAt(view.state.selection.main.head).number;
      if (insideFence(view.state.doc.toString(), lineNumber)) return false;

      const md = htmlToMarkdown(html);
      const plain = data.getData("text/plain");
      // Nothing gained over the plain text → don't intercept.
      if (!md || md === plain.replace(/\n+$/, "")) return false;

      event.preventDefault();
      view.dispatch({
        ...view.state.replaceSelection(md),
        scrollIntoView: true,
        userEvent: "input.paste",
      });
      return true;
    },
  });
}
