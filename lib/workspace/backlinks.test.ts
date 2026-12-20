import { describe, expect, it } from "vitest";

import { backlinksIn, formatBacklinks } from "@/lib/workspace/backlinks";

const ALL = ["Index.md", "Work/Meeting.md", "Daily/2026-01-01.md", "img/shot.png"];

const find = (content: string, target = "Work/Meeting.md", from = "Index.md") =>
  backlinksIn(from, content, target, ALL);

describe("backlinksIn", () => {
  it("finds a basename link", () => {
    expect(find("see [[Meeting]] for the agenda")).toEqual([
      { from: "Index.md", line: 1, text: "see [[Meeting]] for the agenda", embed: false },
    ]);
  });

  it("finds a full-path link", () => {
    expect(find("see [[Work/Meeting]]")).toHaveLength(1);
    expect(find("see [[Work/Meeting.md]]")).toHaveLength(1);
  });

  it("finds a link behind an alias or a heading anchor", () => {
    expect(find("[[Meeting|what we agreed]]")).toHaveLength(1);
    expect(find("[[Meeting#Decisions]]")).toHaveLength(1);
    expect(find("[[Meeting#Decisions|there]]")).toHaveLength(1);
  });

  it("marks an embed as one", () => {
    expect(find("![[Meeting]]")[0].embed).toBe(true);
  });

  it("ignores links to other notes", () => {
    expect(find("[[Index]] and [[Daily/2026-01-01]]")).toEqual([]);
  });

  it("reports the line once however many links it holds", () => {
    // One line, two links to the same note: the answer is where to look, and
    // that is one place.
    expect(find("[[Meeting]] and again [[Work/Meeting]]")).toHaveLength(1);
  });

  it("gives the line number of each hit", () => {
    const links = find(["one", "[[Meeting]]", "three", "![[Meeting]]"].join("\n"));
    expect(links.map((l) => l.line)).toEqual([2, 4]);
  });

  it("leaves a note with no wiki links alone", () => {
    expect(find("just prose, and a [normal](link)")).toEqual([]);
  });

  it("does not match an unresolvable target", () => {
    expect(find("[[Nowhere]]")).toEqual([]);
  });

  it("cuts a very long line", () => {
    const links = find(`${"x".repeat(5000)} [[Meeting]]`);
    expect(links[0].text.length).toBeLessThan(400);
  });
});

describe("formatBacklinks", () => {
  it("says so plainly when nothing links to it", () => {
    expect(formatBacklinks("a.md", [], false)).toBe("Nothing links to a.md.");
  });

  it("groups the lines under the note they are in", () => {
    const text = formatBacklinks(
      "t.md",
      [
        { from: "a.md", line: 1, text: "x", embed: false },
        { from: "a.md", line: 9, text: "y", embed: true },
        { from: "b.md", line: 2, text: "z", embed: false },
      ],
      false,
    );
    expect(text).toBe("a.md\n  1: x\n  9: (embed) y\nb.md\n  2: z");
  });

  it("says when the search was cut short rather than looking complete", () => {
    const text = formatBacklinks("t.md", [{ from: "a.md", line: 1, text: "x", embed: false }], true);
    expect(text).toContain("incomplete");
  });
});
