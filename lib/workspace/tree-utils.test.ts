import { describe, expect, it } from "vitest";

import type { TreeNode } from "@/lib/workspace/tree";
import {
  ancestorDirs,
  buildNoteHref,
  collectDirPaths,
  collectFiles,
  filterNodes,
  flattenVisiblePaths,
  isClaudeMd,
  moveDestinations,
  subtreeDirs,
  topLevelSelection,
} from "@/lib/workspace/tree-utils";

function file(
  name: string,
  path: string,
  isMarkdown = true,
  isImage = false,
): TreeNode {
  return { type: "file", name, path, isMarkdown, isImage } as TreeNode;
}
function dir(name: string, path: string, children: TreeNode[], hasMeta = false): TreeNode {
  return { type: "dir", name, path, children, hasMeta } as TreeNode;
}

describe("isClaudeMd", () => {
  it("matches CLAUDE.md case-insensitively, nothing else", () => {
    expect(isClaudeMd("CLAUDE.md")).toBe(true);
    expect(isClaudeMd("claude.md")).toBe(true);
    expect(isClaudeMd("Claude.MD")).toBe(true);
    expect(isClaudeMd("claude.markdown")).toBe(false);
    expect(isClaudeMd("myclaude.md")).toBe(false);
  });
});

describe("filterNodes", () => {
  const tree = (): TreeNode[] => [
    file("a.md", "a.md"),
    file("notes.txt", "notes.txt", false), // non-markdown
    file("pic.png", "pic.png", false, true), // image
    file("CLAUDE.md", "CLAUDE.md"),
    dir(".git", ".git", [file("x.md", ".git/x.md")]),
    dir("docs", "docs", [file("b.md", "docs/b.md"), file("d.jpg", "docs/d.jpg", false, true)]),
    dir("empty", "empty", [], true), // meta-only folder
    dir("hollow", "hollow", [file("n.txt", "hollow/n.txt", false)]),
    dir("shots", "shots", [file("s.png", "shots/s.png", false, true)]),
  ];

  it("keeps only markdown, hides dot-dirs, CLAUDE.md, images, and empty non-meta folders", () => {
    const out = filterNodes(tree(), false, false);
    const names = out.map((n) => n.name);
    expect(names).toEqual(["a.md", "docs", "empty"]);
  });

  it("reveals dot-dirs and CLAUDE.md when asked", () => {
    const out = filterNodes(tree(), true, true);
    expect(out.map((n) => n.name)).toEqual([
      "a.md",
      "CLAUDE.md",
      ".git",
      "docs",
      "empty",
    ]);
  });

  it("reveals image files (and folders holding only images) when showImages is on", () => {
    const out = filterNodes(tree(), false, false, true);
    expect(out.map((n) => n.name)).toEqual(["a.md", "pic.png", "docs", "empty", "shots"]);
    const docs = out.find((n) => n.name === "docs");
    expect(docs?.type === "dir" && docs.children.map((c) => c.name)).toEqual([
      "b.md",
      "d.jpg",
    ]);
  });

  it("recurses into folders, keeping only visible children", () => {
    const out = filterNodes(tree(), false, false);
    const docs = out.find((n) => n.name === "docs");
    expect(docs?.type === "dir" && docs.children.map((c) => c.name)).toEqual(["b.md"]);
  });
});

describe("collectFiles", () => {
  it("flattens all files under a node", () => {
    const node = dir("root", "root", [
      file("a.md", "root/a.md"),
      dir("sub", "root/sub", [file("b.md", "root/sub/b.md")]),
    ]);
    expect(collectFiles(node).map((f) => f.path)).toEqual([
      "root/a.md",
      "root/sub/b.md",
    ]);
  });
});

describe("collectDirPaths", () => {
  it("lists every directory path depth-first", () => {
    const nodes = [
      dir("a", "a", [dir("b", "a/b", [file("f.md", "a/b/f.md")])]),
      file("top.md", "top.md"),
      dir("c", "c", []),
    ];
    expect(collectDirPaths(nodes)).toEqual(["a", "a/b", "c"]);
  });
});

describe("ancestorDirs", () => {
  it("returns the chain of parent directories", () => {
    expect(ancestorDirs("a/b/note.md")).toEqual(["a", "a/b"]);
    expect(ancestorDirs("note.md")).toEqual([]);
    expect(ancestorDirs(undefined)).toEqual([]);
  });
});

describe("flattenVisiblePaths", () => {
  const nodes = (): TreeNode[] => [
    dir("a", "a", [
      dir("b", "a/b", [file("f.md", "a/b/f.md")]),
      file("g.md", "a/g.md"),
    ]),
    file("top.md", "top.md"),
    dir("c", "c", [file("h.md", "c/h.md")]),
  ];

  it("lists only the root rows when nothing is open", () => {
    expect(flattenVisiblePaths(nodes(), new Set())).toEqual([
      "a",
      "top.md",
      "c",
    ]);
  });

  it("descends into open folders, depth-first", () => {
    expect(flattenVisiblePaths(nodes(), new Set(["a"]))).toEqual([
      "a",
      "a/b",
      "a/g.md",
      "top.md",
      "c",
    ]);
  });

  it("leaves a closed subfolder's children out even when its parent is open", () => {
    // "a" is open but "a/b" isn't — "a/b/f.md" stays hidden.
    expect(flattenVisiblePaths(nodes(), new Set(["a", "c"]))).toEqual([
      "a",
      "a/b",
      "a/g.md",
      "top.md",
      "c",
      "c/h.md",
    ]);
  });
});

describe("subtreeDirs", () => {
  const nodes = (): TreeNode[] => [
    dir("a", "a", [
      dir("b", "a/b", [dir("deep", "a/b/deep", [file("f.md", "a/b/deep/f.md")])]),
      dir("c", "a/c", []),
      file("g.md", "a/g.md"),
    ]),
    file("top.md", "top.md"),
    dir("z", "z", [file("h.md", "z/h.md")]),
  ];

  it("lists the folder and every folder under it, however deep", () => {
    expect(subtreeDirs(nodes(), "a")).toEqual(["a", "a/b", "a/b/deep", "a/c"]);
  });

  it("starts from a nested folder without reaching its siblings", () => {
    expect(subtreeDirs(nodes(), "a/b")).toEqual(["a/b", "a/b/deep"]);
  });

  it("gives just the folder when it holds no others", () => {
    expect(subtreeDirs(nodes(), "z")).toEqual(["z"]);
    expect(subtreeDirs(nodes(), "a/c")).toEqual(["a/c"]);
  });

  it("gives nothing for a file — there is nothing to expand", () => {
    expect(subtreeDirs(nodes(), "top.md")).toEqual([]);
    expect(subtreeDirs(nodes(), "a/b/deep/f.md")).toEqual([]);
  });

  it("gives nothing for a path that isn't in the tree", () => {
    expect(subtreeDirs(nodes(), "nope")).toEqual([]);
    expect(subtreeDirs(nodes(), "")).toEqual([]);
  });
});

describe("topLevelSelection", () => {
  it("keeps paths that don't nest inside each other", () => {
    expect(new Set(topLevelSelection(["a.md", "b/c.md", "d"]))).toEqual(
      new Set(["a.md", "d", "b/c.md"]),
    );
  });

  it("drops a path nested inside a selected folder", () => {
    expect(topLevelSelection(["a", "a/b.md", "a/c/d.md"])).toEqual(["a"]);
  });

  it("does not treat a same-prefix sibling as nested", () => {
    // "ab.md" is not inside "a" — a naive startsWith("a") would wrongly drop it.
    expect(topLevelSelection(["a", "ab.md"])).toEqual(["a", "ab.md"]);
  });

  it("is order-independent", () => {
    expect(topLevelSelection(["a/b.md", "a"])).toEqual(["a"]);
  });
});

describe("buildNoteHref", () => {
  it("encodes each path segment", () => {
    expect(buildNoteHref("me", "workspace", "a b/c.md")).toBe(
      "/workspace/note/me/workspace/a%20b/c.md",
    );
    expect(buildNoteHref("o", "r", "日本語.md")).toBe(
      `/workspace/note/o/r/${encodeURIComponent("日本語.md")}`,
    );
  });
});

describe("moveDestinations", () => {
  const tree = (): TreeNode[] => [
    file("top.md", "top.md"),
    dir("Projects", "Projects", [
      file("p.md", "Projects/p.md"),
      dir("2026", "Projects/2026", [file("q.md", "Projects/2026/q.md")]),
    ]),
    dir("Inbox", "Inbox", []),
  ];

  it("offers the root first, then every folder, sorted", () => {
    expect(moveDestinations("top.md", false, tree()).map((d) => d.path)).toEqual([
      "",
      "Inbox",
      "Projects",
      "Projects/2026",
    ]);
  });

  it("marks the folder the item is already in", () => {
    const found = moveDestinations("Projects/p.md", false, tree());
    expect(found.find((d) => d.path === "Projects")?.blocked).toBe("current");
    expect(found.find((d) => d.path === "Inbox")?.blocked).toBeUndefined();
  });

  it("marks the root as current for an item at the top level", () => {
    const found = moveDestinations("top.md", false, tree());
    expect(found.find((d) => d.path === "")?.blocked).toBe("current");
  });

  it("blocks a folder from being moved into itself or its own subtree", () => {
    const found = moveDestinations("Projects", true, tree());
    expect(found.find((d) => d.path === "Projects")?.blocked).toBe("own-subtree");
    expect(found.find((d) => d.path === "Projects/2026")?.blocked).toBe(
      "own-subtree",
    );
    // Its parent is where it already lives, so that is "current", not blocked
    // as a subtree.
    expect(found.find((d) => d.path === "")?.blocked).toBe("current");
    expect(found.find((d) => d.path === "Inbox")?.blocked).toBeUndefined();
  });

  it("does not treat a same-prefix sibling folder as its own subtree", () => {
    const nodes: TreeNode[] = [
      dir("a", "a", []),
      dir("ab", "ab", []),
    ];
    const found = moveDestinations("a", true, nodes);
    expect(found.find((d) => d.path === "ab")?.blocked).toBeUndefined();
  });
});

describe("filterNodes and .html files", () => {
  const withHtml = (): TreeNode[] => [
    {
      name: "Pages",
      path: "Pages",
      type: "dir",
      isMarkdown: false,
      isImage: false,
      isHtml: false,
      hasMeta: false,
      children: [
        {
          name: "report.html",
          path: "Pages/report.html",
          type: "file",
          isMarkdown: false,
          isImage: false,
          isHtml: true,
          hasMeta: false,
          children: [],
        },
        {
          name: "notes.md",
          path: "Pages/notes.md",
          type: "file",
          isMarkdown: true,
          isImage: false,
          isHtml: false,
          hasMeta: false,
          children: [],
        },
      ],
    },
  ];

  it("shows them by default, beside the notes", () => {
    const out = filterNodes(withHtml(), false, false);
    expect(out[0].children.map((n) => n.name)).toEqual(["report.html", "notes.md"]);
  });

  it("hides them when the setting is off", () => {
    const out = filterNodes(withHtml(), false, false, false, false);
    expect(out[0].children.map((n) => n.name)).toEqual(["notes.md"]);
  });

  it("drops a folder that held nothing but hidden pages", () => {
    const onlyHtml = withHtml();
    onlyHtml[0].children = [onlyHtml[0].children[0]];
    expect(filterNodes(onlyHtml, false, false, false, false)).toEqual([]);
    expect(filterNodes(onlyHtml, false, false, false, true)).toHaveLength(1);
  });
});
