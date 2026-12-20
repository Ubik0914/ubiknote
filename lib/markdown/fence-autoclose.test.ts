import { EditorState } from "@codemirror/state";
import { describe, expect, it } from "vitest";

import { fenceExpansion } from "./fence-autoclose";

/** Types one backtick at `|` in `doc`; returns the text with `|` at the caret. */
function type(doc: string, text = "`"): string | null {
  const at = doc.indexOf("|");
  const state = EditorState.create({ doc: doc.replace("|", "") });
  const spec = fenceExpansion(state, at, at, text);
  if (!spec) return null;
  const next = state.update(spec).state;
  const caret = next.selection.main.head;
  const out = next.doc.toString();
  return out.slice(0, caret) + "|" + out.slice(caret);
}

describe("fenceExpansion", () => {
  it("opens a block with the caret on the line inside", () => {
    expect(type("``|")).toBe("```\n|\n```");
    expect(type("Intro\n\n``|\n\nAfter")).toBe("Intro\n\n```\n|\n```\n\nAfter");
  });

  it("keeps the line's indent on both new lines", () => {
    expect(type("  ``|")).toBe("  ```\n  |\n  ```");
  });

  it("stays plain typing when the backtick closes an open block", () => {
    expect(type("```\ncode\n``|")).toBeNull();
    expect(type("~~~\n``|")).toBeNull();
  });

  it("opens a new block after a closed one", () => {
    expect(type("```\ncode\n```\n\n``|")).toBe("```\ncode\n```\n\n```\n|\n```");
  });

  it("stays plain typing when retyping the opener of a block below", () => {
    expect(type("``|\ncode\n```")).toBeNull();
  });

  it("only acts on the third backtick of an otherwise empty line", () => {
    expect(type("`|")).toBeNull();
    expect(type("a``|")).toBeNull();
    expect(type("``|x")).toBeNull();
    expect(type("``|", "x")).toBeNull();
    expect(type("    ``|")).toBeNull();
  });
});
