import { describe, expect, it } from "vitest";

import { buildGraph, topFolders } from "@/lib/workspace/graph-data";

const notes = [
  { path: "Home.md", content: "See [[Projects/Plan]] and [[Idea|the idea]] and [[Missing]]." },
  { path: "Projects/Plan.md", content: "Back to [[Home]]. Also [link](../Ideas/Idea.md)." },
  { path: "Ideas/Idea.md", content: "![[diagram.png]] and [[Plan#Steps]]" },
  { path: "Lonely.md", content: "No links here." },
  { path: "Ideas/Other.md", content: "[x](https://example.com/a.md) [[Missing]] ![[Embed missing]]" },
];

const ids = (g: ReturnType<typeof buildGraph>) => g.nodes.map((n) => n.id).sort();
const edges = (g: ReturnType<typeof buildGraph>) =>
  g.links.map((l) => `${l.source} — ${l.target}`).sort();

describe("buildGraph", () => {
  it("links notes by wiki links and relative Markdown links, once per pair", () => {
    const g = buildGraph(notes, { orphans: false, unresolved: false });
    expect(edges(g)).toEqual([
      "Home.md — Ideas/Idea.md",
      "Home.md — Projects/Plan.md",
      "Ideas/Idea.md — Projects/Plan.md",
    ]);
    // Lonely and Other link to nothing that exists.
    expect(ids(g)).toEqual(["Home.md", "Ideas/Idea.md", "Projects/Plan.md"]);
  });

  it("keeps orphans when asked", () => {
    const g = buildGraph(notes, { orphans: true, unresolved: false });
    expect(ids(g)).toContain("Lonely.md");
    expect(g.nodes.find((n) => n.id === "Lonely.md")?.degree).toBe(0);
  });

  it("adds a ghost for each missing note, shared by everything that links to it", () => {
    const g = buildGraph(notes, { orphans: false, unresolved: true });
    const ghost = g.nodes.find((n) => n.id === "ghost:missing");
    expect(ghost).toMatchObject({ title: "Missing", ghost: true, degree: 2 });
    // An embed of something missing, and assets, are not notes waiting to be written.
    expect(ids(g).some((id) => id.includes("embed") || id.includes("diagram"))).toBe(false);
  });

  it("records degree, title and top-level folder", () => {
    const g = buildGraph(notes, { orphans: false, unresolved: false });
    expect(g.nodes.find((n) => n.id === "Home.md")).toMatchObject({ title: "Home", folder: "", degree: 2 });
    expect(g.nodes.find((n) => n.id === "Projects/Plan.md")).toMatchObject({ title: "Plan", folder: "Projects" });
  });

  it("does not follow links that leave the workspace", () => {
    const g = buildGraph([{ path: "A.md", content: "[up](../../B.md)" }, { path: "B.md", content: "" }], {
      orphans: false,
      unresolved: false,
    });
    expect(g.links).toEqual([]);
  });
});

describe("topFolders", () => {
  it("ranks folders by how many notes they hold", () => {
    const g = buildGraph(notes, { orphans: true, unresolved: true });
    expect(topFolders(g.nodes, 2)).toEqual(["Ideas", "Projects"]);
  });
});
