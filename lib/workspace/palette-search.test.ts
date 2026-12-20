import { describe, expect, it } from "vitest";

import { MAX_BODY_HITS, noteLabel, searchBodies, snippet } from "@/lib/workspace/palette-search";

const notes = [
  { path: "Projects/Launch.md", content: "# Launch\n\nShip the apple pie.\nApple again, apple thrice.\n#work #launch" },
  { path: "Recipes/Pie.md", content: "---\ntags: [food, baking]\n---\nAn apple pie recipe." },
  { path: "Inbox/Empty.md", content: "nothing here" },
];

describe("searchBodies (text)", () => {
  it("lists notes whose text matches, most matches first, one row each", () => {
    const { kind, hits } = searchBodies(notes, "apple");
    expect(kind).toBe("text");
    expect(hits.map((h) => h.path)).toEqual(["Projects/Launch.md", "Recipes/Pie.md"]);
    expect(hits[0]).toMatchObject({ label: "Launch", line: 3, more: 2 });
    expect(hits[0].text.slice(...hits[0].match!)).toBe("apple");
  });

  it("leaves out notes already offered by name", () => {
    const { hits } = searchBodies(notes, "apple", new Set(["Recipes/Pie.md"]));
    expect(hits.map((h) => h.path)).toEqual(["Projects/Launch.md"]);
  });

  it("waits for two characters", () => {
    expect(searchBodies(notes, "a").hits).toEqual([]);
  });

  it("treats the query as plain text, not a pattern", () => {
    expect(searchBodies([{ path: "a.md", content: "a.b and axb" }], "a.b").hits[0].more).toBe(0);
  });

  it("caps the rows", () => {
    const many = Array.from({ length: MAX_BODY_HITS + 5 }, (_, i) => ({ path: `n${i}.md`, content: "word" }));
    const result = searchBodies(many, "word");
    expect(result.hits).toHaveLength(MAX_BODY_HITS);
    expect(result.truncated).toBe(true);
  });
});

describe("searchBodies (#tag)", () => {
  it("finds inline and frontmatter tags", () => {
    expect(searchBodies(notes, "#launch").hits.map((h) => h.path)).toEqual(["Projects/Launch.md"]);
    expect(searchBodies(notes, "#bak").hits.map((h) => h.path)).toEqual(["Recipes/Pie.md"]);
  });

  it("lists every tagged note for a bare #", () => {
    expect(searchBodies(notes, "#").hits.map((h) => h.label)).toEqual(["Launch", "Pie"]);
  });

  it("points at the line the tag is written on, and lights up the typed part", () => {
    const [hit] = searchBodies(notes, "#lau").hits;
    expect(hit.line).toBe(5);
    expect(hit.text.slice(...hit.match!)).toBe("lau");
  });
});

describe("snippet", () => {
  it("keeps a short line whole", () => {
    expect(snippet("find me here", 5, 7)).toEqual({ text: "find me here", match: [5, 7] });
  });

  it("cuts a long line to a window with the match in it", () => {
    const line = "x ".repeat(100) + "needle" + " y".repeat(100);
    const start = line.indexOf("needle");
    const { text, match } = snippet(line, start, start + 6);
    expect(text.startsWith("…")).toBe(true);
    expect(text.endsWith("…")).toBe(true);
    expect(text.slice(...match)).toBe("needle");
  });
});

describe("noteLabel", () => {
  it("is the file name without .md", () => {
    expect(noteLabel("a/b/My Note.md")).toBe("My Note");
  });
});
