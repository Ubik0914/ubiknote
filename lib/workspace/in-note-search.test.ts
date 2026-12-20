import { describe, expect, it } from "vitest";

import { searchInNote } from "@/lib/workspace/in-note-search";

const NOTE = ["# Title", "", "First line about Cats.", "## Section", "cats again", "```", "# not a heading", "```"].join("\n");

describe("searchInNote", () => {
  it("lists the headings when nothing is typed", () => {
    expect(searchInNote(NOTE, "")).toEqual([
      { line: 1, text: "Title", match: null, level: 1 },
      { line: 4, text: "Section", match: null, level: 2 },
    ]);
  });

  it("finds every line holding the query, case aside, with 1-based lines", () => {
    const hits = searchInNote(NOTE, "CATS");
    expect(hits.map((h) => h.line)).toEqual([3, 5]);
    expect(hits[0].text.slice(...hits[0].match!)).toBe("Cats");
  });

  it("cuts a long line down to the stretch around the match", () => {
    const long = `${"a".repeat(300)}needle${"b".repeat(300)}`;
    const [hit] = searchInNote(long, "needle");
    expect(hit.text.length).toBeLessThanOrEqual(122);
    expect(hit.text.startsWith("…")).toBe(true);
    expect(hit.text.slice(...hit.match!)).toBe("needle");
  });
});
