import { describe, expect, it } from "vitest";

import { completeTree, type TreeReader } from "@/lib/github/tree";
import type { GithubTreeResponse } from "@/lib/github/types";

// #887: a repository too large for one recursive read is read folder by folder.

type Node = { [name: string]: Node | string };
const REPO: Node = {
  "README.md": "r",
  Notes: { "a.md": "a", Deep: { "b.md": "b", More: { "c.md": "c" } } },
  Big: { "x.md": "x", Sub: { "y.md": "y" } },
};

/** Entries under `node` with paths relative to it; SHAs name the full path, as real SHAs identify the object. */
function entries(node: Node, base: string, prefix = ""): GithubTreeResponse["tree"] {
  return Object.entries(node).flatMap(([name, v]) => {
    const path = prefix ? `${prefix}/${name}` : name;
    const full = base ? `${base}/${path}` : path;
    if (typeof v === "string") return [{ path, mode: "100644", type: "blob", sha: `b:${full}`, size: 1 }];
    return [{ path, mode: "040000", type: "tree", sha: `t:${full}` }, ...entries(v, base, path)];
  }) as GithubTreeResponse["tree"];
}

function find(sha: string): Node {
  if (sha === "main") return REPO;
  let node = REPO;
  for (const part of sha.slice(2).split("/")) node = node[part] as Node;
  return node;
}

/** `Big` is too large for a recursive read; everything else is not. */
const read: TreeReader = async (ref, recursive) => {
  const node = find(ref);
  const all = entries(node, ref === "main" ? "" : ref.slice(2));
  const direct = all.filter((e) => !e.path.includes("/"));
  if (recursive && ref === "t:Big") return { sha: ref, url: "", tree: [], truncated: true };
  return { sha: ref, url: "", tree: recursive ? all : direct, truncated: false };
};

describe("completeTree", () => {
  it("lists every file, with paths from the root", async () => {
    const tree = await completeTree(read, "main");
    const blobs = tree.tree.filter((e) => e.type === "blob").map((e) => e.path).sort();
    expect(blobs).toEqual(["Big/Sub/y.md", "Big/x.md", "Notes/Deep/More/c.md", "Notes/Deep/b.md", "Notes/a.md", "README.md"]);
    expect(tree.truncated).toBe(false);
  });

  it("lists each path once", async () => {
    const tree = await completeTree(read, "main");
    const paths = tree.tree.map((e) => e.path);
    expect(new Set(paths).size).toBe(paths.length);
  });
});
