import { beforeEach, describe, expect, it, vi } from "vitest";

// An in-memory store standing in for browser storage, counting full reads.
const store = new Map<string, string>();
const reads = { files: 0, paths: 0 };
let gate: Promise<void> = Promise.resolve();
vi.mock("@/lib/workspace/local-store-idb", () => ({
  listFiles: vi.fn(async () => {
    reads.files += 1;
    await gate;
    return [...store].map(([path, content]) => ({ path, content, updatedAt: 1 }));
  }),
  listPaths: vi.fn(async () => {
    reads.paths += 1;
    await gate;
    return [...store.keys()];
  }),
  getFile: async (p: string) => store.get(p) ?? null,
  putFile: async (p: string, c: string) => void store.set(p, c),
  fileExists: async (p: string) => store.has(p),
  deleteFile: async (p: string) => void store.delete(p),
  deleteDir: async (dir: string) => {
    for (const p of [...store.keys()]) if (p.startsWith(`${dir}/`)) store.delete(p);
  },
  moveDir: async () => [],
  renameFile: async (a: string, b: string) => {
    store.set(b, store.get(a) ?? "");
    store.delete(a);
  },
  seedIfEmpty: async () => {},
  listMediaPaths: async () => [],
  putMedia: async () => {},
  getMedia: async () => null,
}));

import {
  deleteDir,
  deleteFile,
  listFiles,
  listPaths,
  putFile,
  renameFile,
} from "@/lib/workspace/local-store";

// The dispatcher keeps the last full read and shares it, so opening the
// workspace walks the store once rather than once per reader, and a save does
// not cost a walk. What it must never do is answer with a read from before a
// write.

async function reset() {
  // Dropping the snapshot is what a directory change does.
  await deleteDir("__reset__");
  store.clear();
  store.set("a.md", "A");
  store.set("b.md", "B");
  reads.files = 0;
  reads.paths = 0;
  gate = Promise.resolve();
}

beforeEach(reset);

describe("the local store's snapshot", () => {
  it("shares one read between concurrent callers, and answers later ones from it", async () => {
    const [files, paths, again] = await Promise.all([listFiles(), listPaths(), listFiles()]);
    expect(files.map((f) => f.path)).toEqual(["a.md", "b.md"]);
    expect(paths).toEqual(["a.md", "b.md"]);
    expect(again).toEqual(files);
    await listPaths();
    expect(reads).toEqual({ files: 1, paths: 0 });
  });

  it("hands out copies, so a caller's changes do not reach it", async () => {
    const first = await listPaths();
    first.push("x.md");
    expect(await listPaths()).toEqual(["a.md", "b.md"]);
  });

  it("takes this app's saves, renames and deletes without reading again", async () => {
    await listFiles();
    await putFile("a.md", "A2");
    await putFile("c.md", "C");
    await renameFile("b.md", "d.md");
    await deleteFile("c.md");
    const files = await listFiles();
    expect(files.map((f) => [f.path, f.content])).toEqual([
      ["a.md", "A2"],
      ["d.md", "B"],
    ]);
    expect(await listPaths()).toEqual(["a.md", "d.md"]);
    expect(reads.files).toBe(1);
  });

  it("does not keep a read that a write overtook", async () => {
    let open!: () => void;
    gate = new Promise((r) => (open = r));
    const pending = listFiles();
    await putFile("c.md", "C");
    open();
    await pending;
    gate = Promise.resolve();
    expect((await listFiles()).map((f) => f.path)).toEqual(["a.md", "b.md", "c.md"]);
    expect(reads.files).toBe(2);
  });

  it("reads again after a change it cannot patch", async () => {
    await listFiles();
    store.set("dir/e.md", "E");
    await deleteDir("other");
    expect((await listPaths()).sort()).toEqual(["a.md", "b.md", "dir/e.md"]);
  });
});
