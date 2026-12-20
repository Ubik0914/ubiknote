import { describe, expect, it } from "vitest";

import { aliasesByPath, aliasMap, noteAliases } from "@/lib/workspace/aliases";
import { registerAliases, resolveNoteTarget } from "@/lib/workspace/resolve";
import { backlinksIn } from "@/lib/workspace/backlinks";
import { buildGraph } from "@/lib/workspace/graph-data";
import { transformWikiSyntax } from "@/lib/markdown/transform";

describe("noteAliases", () => {
  it("reads a flow list, a block list, a single value and `alias`", () => {
    expect(noteAliases("---\naliases: [JS, \"ECMAScript\"]\n---\nbody")).toEqual(["JS", "ECMAScript"]);
    expect(noteAliases("---\naliases:\n  - One\n  - 'Two'\ntitle: x\n---\n")).toEqual(["One", "Two"]);
    expect(noteAliases("---\nalias: Solo\n---\n")).toEqual(["Solo"]);
  });

  it("drops duplicates and blanks, and reads nothing without frontmatter", () => {
    expect(noteAliases("---\naliases: [a, A, , b]\n---\n")).toEqual(["a", "b"]);
    expect(noteAliases("aliases: [x]")).toEqual([]);
  });
});

const notes = [
  { path: "Lang/JavaScript.md", content: "---\naliases: [JS, Other]\n---\n# JavaScript" },
  { path: "Other.md", content: "# Other" },
  { path: "Uses.md", content: "I write [[JS]] and [[js|in lower case]]." },
];

describe("aliasMap", () => {
  it("maps each alias to its note, leaving real names to their notes", () => {
    const map = aliasMap(notes);
    expect(map.get("js")).toBe("Lang/JavaScript.md");
    expect(map.has("other")).toBe(false);
  });

  it("lists aliases by path", () => {
    expect(aliasesByPath(notes).get("Lang/JavaScript.md")).toEqual(["JS", "Other"]);
  });
});

describe("resolving through aliases", () => {
  const paths = registerAliases(notes.map((n) => n.path), aliasMap(notes));

  it("resolves an alias, case-insensitively, after names", () => {
    expect(resolveNoteTarget("JS", paths)).toBe("Lang/JavaScript.md");
    expect(resolveNoteTarget("js", paths)).toBe("Lang/JavaScript.md");
    expect(resolveNoteTarget("Other", paths)).toBe("Other.md");
  });

  it("does not leak to a list the aliases were not attached to", () => {
    expect(resolveNoteTarget("JS", notes.map((n) => n.path))).toBeNull();
  });

  it("makes the read view link the alias to the note", () => {
    const out = transformWikiSyntax("[[JS]]", { owner: "o", repo: "r", ref: "main", allPaths: paths });
    expect(out).toBe("[JS](/workspace/note/o/r/Lang/JavaScript.md)");
  });

  it("counts an alias link as a backlink, and as a graph edge", () => {
    expect(backlinksIn("Uses.md", notes[2].content, "Lang/JavaScript.md", paths)).toHaveLength(1);
    const graph = buildGraph(notes, { orphans: false, unresolved: false });
    expect(graph.links.some((l) => [l.source, l.target].includes("Uses.md"))).toBe(true);
  });
});
