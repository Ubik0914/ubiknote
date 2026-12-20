import { describe, expect, it } from "vitest";

import {
  footnoteAt,
  footnoteCounterpart,
  footnotesInLine,
} from "@/lib/markdown/footnotes";

const ids = (text: string) =>
  footnotesInLine(text).map((label) => `${label.kind}:${label.id}`);

describe("footnotesInLine", () => {
  it("finds a reference in the middle of a sentence", () => {
    expect(footnotesInLine("Some claim[^4] here.")).toEqual([
      { id: "4", kind: "ref", from: 10, to: 14 },
    ]);
  });

  it("finds two of them side by side", () => {
    // The pair from the report: `[^4][^5]`, which CodeMirror read as two
    // shortcut link references and painted accordingly.
    expect(ids("Some claim[^4][^5] and more")).toEqual(["ref:4", "ref:5"]);
  });

  it("reads the label that opens a line as the definition", () => {
    expect(footnotesInLine("[^4]: The fourth.")).toEqual([
      { id: "4", kind: "def", from: 0, to: 4 },
    ]);
  });

  it("lets a definition cite another footnote", () => {
    expect(ids("[^4]: As noted[^5].")).toEqual(["def:4", "ref:5"]);
  });

  it("allows the three spaces a definition may be indented by", () => {
    expect(ids("   [^4]: indented")).toEqual(["def:4"]);
    // Four is a code block, so that label refers rather than defines.
    expect(ids("    [^4]: indented")).toEqual(["ref:4"]);
  });

  it("takes a name, not only a number", () => {
    expect(ids("see[^note-1] and[^参照]")).toEqual(["ref:note-1", "ref:参照"]);
  });

  it("is not fooled by things that only look like one", () => {
    expect(ids("[^] empty")).toEqual([]);
    expect(ids("[^ 4] spaced")).toEqual([]);
    expect(ids("[not a footnote]")).toEqual([]);
    expect(ids("a [^ unclosed")).toEqual([]);
  });

  it("leaves an escaped bracket alone", () => {
    expect(ids(String.raw`\[^4] is written out`)).toEqual([]);
    // The escape is itself escaped, so the bracket is a bracket again.
    expect(ids(String.raw`\\[^4] still counts`)).toEqual(["ref:4"]);
  });
});

describe("footnoteAt", () => {
  const line = "Some claim[^4] here.";

  it("answers anywhere inside the label, and on either bracket", () => {
    expect(footnoteAt(line, 10)?.id).toBe("4");
    expect(footnoteAt(line, 12)?.id).toBe("4");
    expect(footnoteAt(line, 14)?.id).toBe("4");
  });

  it("says nothing for the text around it", () => {
    expect(footnoteAt(line, 4)).toBeNull();
    expect(footnoteAt(line, 17)).toBeNull();
  });

  it("picks the one the column is in when two are adjacent", () => {
    const pair = "x[^4][^5]";
    expect(footnoteAt(pair, 2)?.id).toBe("4");
    expect(footnoteAt(pair, 7)?.id).toBe("5");
  });
});

describe("footnoteCounterpart", () => {
  const doc = [
    "Some claim[^4] and another[^note].",
    "",
    "[^4]: The fourth.",
    "[^note]: A named one, citing[^4].",
  ].join("\n");

  it("takes a reference to its definition", () => {
    const at = footnoteCounterpart(doc, { id: "4", kind: "ref" });
    expect(doc.slice(at!.from, at!.to)).toBe("[^4]");
    expect(at!.from).toBe(doc.indexOf("[^4]: "));
  });

  it("takes a definition to the first place it is cited", () => {
    const at = footnoteCounterpart(doc, { id: "note", kind: "def" });
    expect(at!.from).toBe(doc.indexOf("[^note]"));
  });

  it("goes to the definition, not to another mention", () => {
    // `[^4]` is cited twice; from either one the counterpart is the one
    // definition, never the other reference.
    const at = footnoteCounterpart(doc, { id: "4", kind: "ref" });
    expect(doc.slice(at!.from - 1, at!.from)).toBe("\n");
  });

  it("has nothing to say for a footnote with only one end", () => {
    expect(footnoteCounterpart(doc, { id: "missing", kind: "ref" })).toBeNull();
    expect(footnoteCounterpart("[^x]: alone", { id: "x", kind: "def" })).toBeNull();
  });
});
