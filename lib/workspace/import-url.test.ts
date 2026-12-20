import { describe, expect, it } from "vitest";

import { blobPaths, importPath } from "@/lib/workspace/import-url";
import type { TreeNode } from "@/lib/workspace/tree";

const file = (path: string): TreeNode => ({
  name: path.split("/").pop()!,
  path,
  type: "file",
  isMarkdown: path.endsWith(".md"),
  isImage: false, isHtml: false,
  hasMeta: false,
  children: [],
});
const dir = (path: string, children: TreeNode[]): TreeNode => ({
  name: path.split("/").pop()!,
  path,
  type: "dir",
  isMarkdown: false,
  isImage: false, isHtml: false,
  hasMeta: false,
  children,
});

const AT = new Date(2026, 5, 29, 15, 30, 45);

describe("blobPaths", () => {
  it("flattens files out of the tree and leaves folders behind", () => {
    const tree = [
      file("top.md"),
      dir("Work", [file("Work/plan.md"), dir("Work/old", [file("Work/old/a.md")])]),
    ];
    expect(blobPaths(tree)).toEqual(["top.md", "Work/plan.md", "Work/old/a.md"]);
  });
});

describe("importPath", () => {
  const markdown = "## Cooking rice\n\n> 出典: <https://example.com>\n\nBody.";

  it("files the page under its title, in the folder given", () => {
    expect(importPath({ dir: "", markdown, existingPaths: [] })).toBe("Cooking rice.md");
    expect(importPath({ dir: "Work", markdown, existingPaths: [] })).toBe(
      "Work/Cooking rice.md",
    );
  });

  it("numbers the name when that page is already saved", () => {
    // Clipping the same page twice should not overwrite the first copy.
    expect(
      importPath({ dir: "", markdown, existingPaths: ["Cooking rice.md"] }),
    ).toBe("Cooking rice 1.md");
    expect(
      importPath({
        dir: "",
        markdown,
        existingPaths: ["Cooking rice.md", "Cooking rice 1.md"],
      }),
    ).toBe("Cooking rice 2.md");
  });

  it("only considers names in the same folder", () => {
    expect(
      importPath({ dir: "Work", markdown, existingPaths: ["Cooking rice.md"] }),
    ).toBe("Work/Cooking rice.md");
  });

  it("falls back to a timestamp when there is no title to use", () => {
    expect(importPath({ dir: "", markdown: "", existingPaths: [], now: AT })).toBe(
      "2026-06-29-153045.md",
    );
  });

  it("keeps a title that would break a path out of the filename", () => {
    const awkward = "## a/b: c?\n\nBody.";
    const path = importPath({ dir: "", markdown: awkward, existingPaths: [] });
    expect(path).toBe("a b c.md");
    expect(path.split("/")).toHaveLength(1);
  });
});
