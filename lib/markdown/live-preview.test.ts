// @vitest-environment jsdom
import { markdown, markdownLanguage } from "@codemirror/lang-markdown";
import { EditorSelection, EditorState } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { afterEach, describe, expect, it } from "vitest";

import { livePreview } from "@/lib/markdown/live-preview";

let view: EditorView | null = null;

afterEach(() => {
  view?.destroy();
  view = null;
});

/** An editor on `doc` with the caret at its very end, away from every line tested. */
function open(doc: string): EditorView {
  const state = EditorState.create({
    doc,
    selection: EditorSelection.cursor(doc.length),
    extensions: [markdown({ base: markdownLanguage }), livePreview()],
  });
  view = new EditorView({ state, parent: document.body });
  return view;
}

/** The rendered text of the line whose source starts with `start`. */
function lineText(v: EditorView, start: string): string {
  const line = [...v.contentDOM.querySelectorAll(".cm-line")].find((l) =>
    (l.textContent ?? "").includes(start.replace(/^[-#]+\s*/, "")),
  );
  if (!line) throw new Error(`no line for ${start}`);
  return line.textContent ?? "";
}

describe("live preview and code blocks", () => {
  it("renders list and heading markers outside code", () => {
    const v = open("## Title\n\n- item\n\nend");
    expect(lineText(v, "## Title")).toBe("Title");
    expect(v.contentDOM.querySelectorAll(".cm-list-mark").length).toBe(1);
  });

  it("leaves a fenced block's lines as written", () => {
    const v = open("```md\n## Inside\n- fenced item\n```\n\nend");
    expect(lineText(v, "## Inside")).toBe("## Inside");
    expect(lineText(v, "- fenced item")).toBe("- fenced item");
    expect(v.contentDOM.querySelectorAll(".cm-list-mark").length).toBe(0);
  });

  it("leaves an indented code block's lines as written", () => {
    const v = open("para\n\n    - indented item\n\nend");
    expect(lineText(v, "- indented item")).toBe("    - indented item");
    expect(v.contentDOM.querySelectorAll(".cm-list-mark").length).toBe(0);
  });
});
