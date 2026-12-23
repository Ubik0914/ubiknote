import { EditorState } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { describe, expect, it } from "vitest";

import {
  buildFenceDecorations,
  buildFenceEditingDecorations,
  fenceBlocks,
  mathBlocks,
  fenceWidgets,
} from "@/lib/markdown/fence-widgets";

function ranges(doc: string, cursor: number): { from: number; to: number }[] {
  const state = EditorState.create({ doc, selection: { anchor: cursor } });
  const set = buildFenceDecorations(state);
  const out: { from: number; to: number }[] = [];
  const cur = set.iter();
  while (cur.value) {
    out.push({ from: cur.from, to: cur.to });
    cur.next();
  }
  return out;
}

describe("mathBlocks", () => {
  it("leaves an unclosed $$ alone", () => {
    expect(mathBlocks(["$$", "x"])).toEqual([]);
  });
  it("reads the formula between the delimiters", () => {
    expect(mathBlocks(["$$", "a + b", "$$"])).toEqual([{ type: "math", start: 0, end: 2, tex: "a + b" }]);
  });
});

describe("fenceBlocks", () => {
  it("finds a closed backtick fence with its language and code", () => {
    const blocks = fenceBlocks(["intro", "```js", "const a = 1;", "```", "tail"]);
    expect(blocks).toEqual([
      { type: "code", start: 1, end: 3, lang: "js", code: "const a = 1;" },
    ]);
  });

  it("finds tilde fences and lowercases the info word", () => {
    const blocks = fenceBlocks(["~~~PY", "x = 1", "~~~"]);
    expect(blocks).toEqual([
      { type: "code", start: 0, end: 2, lang: "py", code: "x = 1" },
    ]);
  });

  it("reports a fence without an info string as lang null", () => {
    expect(fenceBlocks(["```", "text", "```"])[0]).toMatchObject({ lang: null });
  });

  it("treats an unclosed fence as running to the end (no blocks after it)", () => {
    expect(fenceBlocks(["```js", "const a = 1;", "", "---"])).toEqual([]);
  });

  it("does not pair a backtick fence with a tilde closer", () => {
    expect(fenceBlocks(["```", "code", "~~~"])).toEqual([]);
  });

  it("detects ---, ***, ___ and spaced rules as hr", () => {
    const blocks = fenceBlocks(["---", "", "***", "", "___", "", "- - -"]);
    expect(blocks.map((b) => b.type)).toEqual(["hr", "hr", "hr", "hr"]);
    expect(blocks.map((b) => b.start)).toEqual([0, 2, 4, 6]);
  });

  it("does not take a setext heading underline for an hr", () => {
    expect(fenceBlocks(["Heading", "---"])).toEqual([]);
  });

  it("skips YAML frontmatter delimiters", () => {
    const blocks = fenceBlocks(["---", "title: x", "---", "", "---"]);
    expect(blocks).toEqual([{ type: "hr", start: 4, end: 4 }]);
  });

  it("does not report an hr inside a code fence", () => {
    const blocks = fenceBlocks(["```", "", "---", "```"]);
    expect(blocks).toEqual([
      { type: "code", start: 0, end: 3, lang: null, code: "\n---" },
    ]);
  });
});

describe("fence widget decorations", () => {
  const DOC = ["intro", "", "```js", "const a = 1;", "```", "", "---", "", "tail"].join("\n");

  it("widgetises a fence and an hr when the caret is outside them", () => {
    const out = ranges(DOC, 0);
    expect(out).toHaveLength(2);
    const fenceStart = DOC.indexOf("```js");
    const fenceEnd = DOC.indexOf("\n\n---");
    expect(out[0]).toEqual({ from: fenceStart, to: fenceEnd });
    expect(out[1]).toEqual({ from: DOC.indexOf("---"), to: DOC.indexOf("---") + 3 });
  });

  it("reveals the source when the caret is inside the fence", () => {
    const inside = DOC.indexOf("const") + 2;
    const out = ranges(DOC, inside);
    expect(out).toHaveLength(1); // only the hr stays rendered
    expect(out[0].from).toBe(DOC.indexOf("---"));
  });

  it("reveals the source when the caret is on the hr line", () => {
    const out = ranges(DOC, DOC.indexOf("---") + 1);
    expect(out).toHaveLength(1); // only the fence stays rendered
    expect(out[0].from).toBe(DOC.indexOf("```js"));
  });

  it("previews a mermaid fence while the caret is outside it (DR-14)", () => {
    const doc = ["intro", "```mermaid", "graph TD;", "```"].join("\n");
    expect(ranges(doc, 0)).toEqual([{ from: doc.indexOf("```mermaid"), to: doc.length }]);
    expect(ranges(doc, doc.indexOf("graph") + 1)).toHaveLength(0);
  });

  it("previews $$ math blocks, one-line and multi-line, outside code fences", () => {
    const doc = ["intro", "$$x^2$$", "", "$$", "\\frac{a}{b}", "$$", "", "```", "$$", "not math", "$$", "```"].join("\n");
    const out = ranges(doc, 0);
    const math = out.filter((r) => r.from === doc.indexOf("$$x^2$$") || r.from === doc.indexOf("$$\n\\frac"));
    expect(math).toHaveLength(2);
    // the caret inside the multi-line block reveals it
    expect(ranges(doc, doc.indexOf("frac")).some((r) => r.from === doc.indexOf("$$\n\\frac"))).toBe(false);
  });

  it("keeps drawio fences as source (the view renders a diagram instead)", () => {
    const doc = ["```drawio", "<mxGraphModel></mxGraphModel>", "```"].join("\n");
    expect(ranges(doc, 0)).toHaveLength(0);
  });

  it("registers as a state field (block widgets need state, not a plugin)", () => {
    const state = EditorState.create({ doc: DOC, extensions: [fenceWidgets()] });
    expect(state.doc.lines).toBe(9);
  });

  it("registers the rendered fence/hr ranges as atomic (#308 fix)", () => {
    // Regression test: arrow-key navigation used to drop the caret inside a
    // collapsed fence/hr, instantly reverting it to raw source mid-motion and
    // making the caret land somewhere other than the (now stale) collapsed
    // layout it was computed against. atomicRanges makes motion commands
    // skip the whole widget instead, the same fix table-widget.ts already
    // uses.
    const state = EditorState.create({ doc: DOC, extensions: [fenceWidgets()] });
    const providers = state.facet(EditorView.atomicRanges);
    expect(providers.length).toBeGreaterThan(0);
    // Each provider is `(view) => RangeSet`; it only reads `view.state` here,
    // so a minimal fake view works without a real DOM/EditorView.
    const fakeView = { state } as unknown as EditorView;
    const atomic = providers.map((p) => p(fakeView));
    const found: { from: number; to: number }[] = [];
    for (const set of atomic) {
      const cur = set.iter();
      while (cur.value) {
        found.push({ from: cur.from, to: cur.to });
        cur.next();
      }
    }
    // Same ranges as the rendered decorations themselves.
    expect(found).toEqual(ranges(DOC, 0));
  });
});

describe("fence editing highlight (caret inside a fence stays rendered)", () => {
  const DOC = ["intro", "", "```js", "const a = 1;", "```", "", "tail"].join("\n");

  function editingDecos(doc: string, cursor: number) {
    const state = EditorState.create({ doc, selection: { anchor: cursor } });
    const set = buildFenceEditingDecorations(state);
    const out: { from: number; to: number; cls: string }[] = [];
    const cur = set.iter();
    while (cur.value) {
      const spec = cur.value.spec as { class?: string };
      out.push({ from: cur.from, to: cur.to, cls: spec.class ?? "" });
      cur.next();
    }
    return out;
  }

  it("produces no decorations while the caret is outside the fence", () => {
    expect(editingDecos(DOC, 0)).toHaveLength(0);
  });

  it("lines up a cm-fence-src line decoration for every fence line, markers included", () => {
    const inside = DOC.indexOf("const") + 2;
    const out = editingDecos(DOC, inside);
    const lineDecos = out.filter((d) => d.cls.startsWith("cm-fence-src"));
    expect(lineDecos.map((d) => [d.from, d.cls])).toEqual([
      [DOC.indexOf("```js"), "cm-fence-src cm-fence-open"],
      [DOC.indexOf("const a"), "cm-fence-src"],
      [DOC.indexOf("```", DOC.indexOf("```js") + 1), "cm-fence-src cm-fence-close"],
    ]);
  });

  it("highlights recognized-language tokens as hljs-* mark decorations", () => {
    const inside = DOC.indexOf("const") + 2;
    const out = editingDecos(DOC, inside);
    const keyword = out.find((d) => d.cls.includes("hljs-keyword"));
    expect(keyword).toBeDefined();
    const from = DOC.indexOf("const a = 1;");
    expect(keyword).toMatchObject({ from, to: from + "const".length });
  });

  it("skips highlighting for an unregistered/absent language", () => {
    const doc = ["```made-up-lang", "whatever content", "```"].join("\n");
    const out = editingDecos(doc, doc.indexOf("whatever") + 1);
    expect(out.some((d) => d.cls.includes("hljs-"))).toBe(false);
    // Still gets the background line class though.
    expect(out.filter((d) => d.cls.startsWith("cm-fence-src"))).toHaveLength(3);
  });

  it("stays out of mermaid/drawio fences (raw source, no diagram-as-code coloring)", () => {
    const doc = ["```mermaid", "graph TD;", "```"].join("\n");
    expect(editingDecos(doc, doc.indexOf("graph") + 1)).toHaveLength(0);
  });
});
