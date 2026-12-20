import { describe, expect, it } from "vitest";

import { formatMatches, matchNote, parseQuery } from "@/lib/workspace/search-notes";

describe("parseQuery", () => {
  it("splits on whitespace and lowercases", () => {
    expect(parseQuery("Auth  Token")).toEqual(["auth", "token"]);
  });

  it("keeps a quoted phrase as one term", () => {
    expect(parseQuery('"release checklist" ship')).toEqual(["release checklist", "ship"]);
  });

  it("yields nothing for an empty query", () => {
    // Which matches nothing rather than everything — list_notes is the tool
    // for "show me the whole workspace".
    expect(parseQuery("")).toEqual([]);
    expect(parseQuery('  ""  ')).toEqual([]);
  });
});

describe("matchNote", () => {
  const NOTE = ["# Deploy", "", "Rotate the auth token first.", "Then ship it.", ""].join("\n");

  it("returns the lines that matched, with their numbers", () => {
    const match = matchNote("Ops/Deploy.md", NOTE, ["token"]);
    expect(match).toEqual({
      path: "Ops/Deploy.md",
      lines: [{ line: 3, text: "Rotate the auth token first." }],
      total: 1,
    });
  });

  it("requires every term, but not on the same line", () => {
    // "deploy" is only in the heading, "ship" only in the last line.
    expect(matchNote("x.md", NOTE, ["deploy", "ship"])?.total).toBe(2);
    expect(matchNote("x.md", NOTE, ["deploy", "absent"])).toBeNull();
  });

  it("matches a term found only in the path", () => {
    const match = matchNote("Work/Meeting notes.md", "nothing relevant", ["meeting"]);
    // A true match with no lines to show, rather than no match at all.
    expect(match).not.toBeNull();
    expect(match!.lines).toEqual([]);
  });

  it("is case-insensitive", () => {
    expect(matchNote("x.md", "Rotate the AUTH token", ["auth"])?.total).toBe(1);
  });

  it("treats a quoted phrase as one string", () => {
    expect(matchNote("x.md", "a release checklist here", ["release checklist"])).not.toBeNull();
    expect(matchNote("x.md", "release, then checklist", ["release checklist"])).toBeNull();
  });

  it("caps the lines it returns but still counts them all", () => {
    const many = Array.from({ length: 20 }, (_, i) => `hit ${i}`).join("\n");
    const match = matchNote("x.md", many, ["hit"], { maxLines: 3 })!;
    expect(match.lines).toHaveLength(3);
    expect(match.total).toBe(20);
  });

  it("cuts a very long line so one minified file cannot flood the reply", () => {
    const match = matchNote("x.md", `${"x".repeat(5000)} needle`, ["needle"])!;
    expect(match.lines[0].text.length).toBeLessThan(400);
    expect(match.lines[0].text.endsWith("…")).toBe(true);
  });

  it("matches nothing when there are no terms", () => {
    expect(matchNote("x.md", NOTE, [])).toBeNull();
  });
});

describe("formatMatches", () => {
  it("says so plainly when nothing matched", () => {
    expect(formatMatches([], false)).toBe("No notes matched.");
  });

  it("lists each note with its matching lines underneath", () => {
    const text = formatMatches(
      [{ path: "a.md", lines: [{ line: 3, text: "the line" }], total: 1 }],
      false,
    );
    expect(text).toBe("a.md\n  3: the line");
  });

  it("says how many more lines matched than it showed", () => {
    const text = formatMatches(
      [{ path: "a.md", lines: [{ line: 1, text: "one" }], total: 4 }],
      false,
    );
    expect(text).toContain("… 3 more matching lines");
  });

  it("tells the caller when the search itself was cut short", () => {
    const text = formatMatches([{ path: "a.md", lines: [], total: 0 }], true);
    expect(text).toContain("narrow the query");
  });
});
