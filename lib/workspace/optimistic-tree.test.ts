import { describe, expect, it } from "vitest";

import {
  holdTreeChange,
  subscribeTreeChanges,
  applyToPaths,
  applyTreeChanges,
  changesFromBatch,
  isReflected,
  treePaths,
} from "@/lib/workspace/optimistic-tree";
import { buildFileTree, type TreeNode } from "@/lib/workspace/tree";

const tree = (...paths: string[]) =>
  buildFileTree(paths.map((path) => ({ path, mode: "100644", type: "blob" as const, sha: "" })));

function find(nodes: TreeNode[], path: string): TreeNode | undefined {
  for (const n of nodes) {
    if (n.path === path) return n;
    const inner = find(n.children, path);
    if (inner) return inner;
  }
}

describe("changesFromBatch", () => {
  it("reads each operation as the change it makes to the tree", () => {
    expect(
      changesFromBatch([
        { kind: "put", path: "A/.meta" },
        { kind: "delete", path: "B.md" },
        { kind: "delete-dir", path: "C" },
        { kind: "move", oldPath: "D.md", newPath: "E.md" },
        { kind: "move-dir", oldPath: "F", newPath: "G/F" },
      ]),
    ).toEqual([
      { kind: "add", path: "A/.meta" },
      { kind: "remove", path: "B.md" },
      { kind: "remove", path: "C" },
      { kind: "move", from: "D.md", to: "E.md" },
      { kind: "move", from: "F", to: "G/F" },
    ]);
  });
});

describe("applyToPaths", () => {
  it("removes a folder with everything in it, and nothing that only shares its prefix", () => {
    expect(applyToPaths(["A/x.md", "A/y/z.md", "AB.md"], [{ kind: "remove", path: "A" }])).toEqual(["AB.md"]);
  });
  it("moves a folder with everything in it", () => {
    expect(applyToPaths(["A/x.md", "A/y/z.md", "AB.md"], [{ kind: "move", from: "A", to: "Q/A" }])).toEqual([
      "Q/A/x.md",
      "Q/A/y/z.md",
      "AB.md",
    ]);
  });
  it("does not add what is already there", () => {
    expect(applyToPaths(["A.md"], [{ kind: "add", path: "A.md" }])).toEqual(["A.md"]);
  });
});

describe("applyTreeChanges", () => {
  it("returns the same tree when there is nothing to change", () => {
    const t = tree("A.md");
    expect(applyTreeChanges(t, [])).toBe(t);
  });

  it("shows a new note at once, marked as on its way", () => {
    const next = applyTreeChanges(tree("A.md"), [{ kind: "add", path: "Inbox/B.md" }]);
    expect(find(next, "Inbox/B.md")?.pending).toBe(true);
    expect(find(next, "Inbox")?.pending).toBe(true);
    expect(find(next, "A.md")?.pending).toBeUndefined();
  });

  it("shows a new empty folder by its marker", () => {
    const next = applyTreeChanges(tree("A.md"), [{ kind: "add", path: "New/.meta" }]);
    const folder = find(next, "New");
    expect(folder).toMatchObject({ type: "dir", hasMeta: true, pending: true });
  });

  it("moves a note, and only the moved one is on its way", () => {
    const next = applyTreeChanges(tree("A.md", "B.md"), [{ kind: "move", from: "A.md", to: "Done/A.md" }]);
    expect(find(next, "A.md")).toBeUndefined();
    expect(find(next, "Done/A.md")?.pending).toBe(true);
    expect(find(next, "B.md")?.pending).toBeUndefined();
  });

  it("does not mark anything when asked not to", () => {
    const next = applyTreeChanges(tree("A.md"), [{ kind: "add", path: "B.md" }], { mark: false });
    expect(find(next, "B.md")?.pending).toBeUndefined();
  });

  it("keeps a folder's marker through a round trip", () => {
    expect(treePaths(applyTreeChanges(tree("K/.meta", "A.md"), [{ kind: "add", path: "B.md" }]))).toEqual(
      expect.arrayContaining(["K/.meta", "A.md", "B.md"]),
    );
  });
});

describe("isReflected", () => {
  it("knows when the server's tree shows an add, a remove and a move", () => {
    const server = tree("New/.meta", "Done/A.md", "B.md");
    expect(
      isReflected(server, [
        { kind: "add", path: "New/.meta" },
        { kind: "remove", path: "Gone.md" },
        { kind: "move", from: "A.md", to: "Done/A.md" },
      ]),
    ).toBe(true);
  });
  it("knows when it does not yet", () => {
    const stale = tree("A.md", "B.md");
    expect(isReflected(stale, [{ kind: "move", from: "A.md", to: "Done/A.md" }])).toBe(false);
    expect(isReflected(stale, [{ kind: "remove", path: "B.md" }])).toBe(false);
  });
});

describe("holdTreeChange", () => {
  it("announces the change at once and reports how the write went later", async () => {
    const log: string[] = [];
    const off = subscribeTreeChanges({
      begin: (c) => log.push(`begin ${c.changes.map((x) => x.kind).join(",")}`),
      landed: () => log.push("landed"),
      failed: () => log.push("failed"),
    });
    const ok = holdTreeChange("o", "r", [{ kind: "remove", path: "a.md" }]);
    const bad = holdTreeChange("o", "r", [{ kind: "add", path: "b.md" }]);
    expect(log).toEqual(["begin remove", "begin add"]);
    ok.landed();
    ok.failed(); // a second answer is ignored
    bad.failed();
    await new Promise((r) => setTimeout(r, 0));
    expect(log).toEqual(["begin remove", "begin add", "landed", "failed"]);
    off();
  });
});
