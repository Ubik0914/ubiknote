import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("./client", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./client")>();
  return { ...actual, githubJson: vi.fn() };
});

import { githubJson } from "./client";
import { commitBatch, type BatchOp } from "./batch";

const githubJsonMock = vi.mocked(githubJson);

const OWNER = "octocat";
const REPO = "notes";
const BRANCH = "main";
const HEAD = "head-commit";
const BASE_TREE = "base-tree";

/** What the repository holds: path -> blob sha. */
const TREE = {
  "a.md": "blob-a",
  "b.md": "blob-b",
  "c.md": "blob-c",
  "Folder/.meta": "blob-meta",
};

type Sent = { url: string; body: Record<string, unknown> };

/** The reads, with every `contents/` lookup recorded so they can be counted. */
function installReads({ truncated = false } = {}) {
  const contentsReads: string[] = [];
  githubJsonMock.mockImplementation((async (_token: string, path: string) => {
    if (path.includes("/git/ref/heads/")) return { object: { sha: HEAD } };
    if (path.includes(`/git/commits/${HEAD}`)) {
      return { tree: { sha: BASE_TREE }, parents: [{ sha: "head-parent" }] };
    }
    if (path.includes("/git/trees/")) {
      return {
        truncated,
        tree: Object.entries(TREE).map(([p, sha]) => ({
          path: p,
          mode: "100644",
          type: "blob",
          sha,
        })),
      };
    }
    if (path.includes("/contents/")) {
      const file = decodeURIComponent(path.split("/contents/")[1].split("?")[0]);
      contentsReads.push(file);
      const sha = TREE[file as keyof typeof TREE];
      if (!sha) throw new Error(`404 ${file}`);
      return { sha };
    }
    throw new Error(`unexpected githubJson call: ${path}`);
  }) as unknown as typeof githubJson);
  return contentsReads;
}

function installWrites(sent: Sent[]) {
  global.fetch = vi.fn(async (url: string, init: RequestInit) => {
    const body = JSON.parse(String(init.body)) as Record<string, unknown>;
    sent.push({ url: String(url), body });
    return {
      ok: true,
      json: async () =>
        String(url).includes("/git/trees") ? { sha: "new-tree" } : { sha: "new-commit" },
      headers: new Headers(),
    } as unknown as Response;
  }) as unknown as typeof fetch;
}

const move = (from: string, to: string): BatchOp => ({
  kind: "move",
  oldPath: from,
  newPath: to,
});

const treeOf = (sent: Sent[]) =>
  sent.find((s) => s.url.endsWith("/git/trees"))!.body.tree;

beforeEach(() => {
  vi.clearAllMocks();
});

describe("commitBatch — moving files", () => {
  it("takes each source sha from the base tree it already read", async () => {
    const sent: Sent[] = [];
    installWrites(sent);
    const contentsReads = installReads();

    await commitBatch("tok", OWNER, REPO, BRANCH, "msg", [
      move("a.md", "x/a.md"),
      move("b.md", "x/b.md"),
      move("c.md", "x/c.md"),
    ]);

    // The point: three moves, no per-file reads at all.
    expect(contentsReads).toEqual([]);
    expect(treeOf(sent)).toEqual([
      { path: "x/a.md", mode: "100644", type: "blob", sha: "blob-a" },
      { path: "a.md", mode: "100644", type: "blob", sha: null },
      { path: "x/b.md", mode: "100644", type: "blob", sha: "blob-b" },
      { path: "b.md", mode: "100644", type: "blob", sha: null },
      { path: "x/c.md", mode: "100644", type: "blob", sha: "blob-c" },
      { path: "c.md", mode: "100644", type: "blob", sha: null },
    ]);
  });

  it("reads the source when there is no base tree to read it from", async () => {
    // `overwrite` skips the conflict check, so no tree is fetched.
    const sent: Sent[] = [];
    installWrites(sent);
    const contentsReads = installReads();

    await commitBatch("tok", OWNER, REPO, BRANCH, "msg", [move("a.md", "x/a.md")], {
      overwrite: true,
    });

    expect(contentsReads).toEqual(["a.md"]);
    expect(treeOf(sent)).toEqual([
      { path: "x/a.md", mode: "100644", type: "blob", sha: "blob-a" },
      { path: "a.md", mode: "100644", type: "blob", sha: null },
    ]);
  });

  it("reads the source when the tree came back truncated", async () => {
    const sent: Sent[] = [];
    installWrites(sent);
    const contentsReads = installReads({ truncated: true });

    await commitBatch("tok", OWNER, REPO, BRANCH, "msg", [
      move("a.md", "x/a.md"),
      move("b.md", "x/b.md"),
    ]);

    expect(contentsReads.sort()).toEqual(["a.md", "b.md"]);
    expect(treeOf(sent)).toEqual([
      { path: "x/a.md", mode: "100644", type: "blob", sha: "blob-a" },
      { path: "a.md", mode: "100644", type: "blob", sha: null },
      { path: "x/b.md", mode: "100644", type: "blob", sha: "blob-b" },
      { path: "b.md", mode: "100644", type: "blob", sha: null },
    ]);
  });

  it("still refuses a move onto a path that exists", async () => {
    const sent: Sent[] = [];
    installWrites(sent);
    installReads();

    await expect(
      commitBatch("tok", OWNER, REPO, BRANCH, "msg", [move("a.md", "b.md")]),
    ).rejects.toMatchObject({ name: "BatchConflictError", paths: ["b.md"] });
    expect(sent).toEqual([]);
  });

  it("still fails when the source does not exist", async () => {
    const sent: Sent[] = [];
    installWrites(sent);
    installReads({ truncated: true });

    await expect(
      commitBatch("tok", OWNER, REPO, BRANCH, "msg", [move("gone.md", "x.md")]),
    ).rejects.toThrow("404 gone.md");
    expect(sent).toEqual([]);
  });

  it("skips a move that goes nowhere", async () => {
    const sent: Sent[] = [];
    installWrites(sent);
    const contentsReads = installReads();

    const result = await commitBatch("tok", OWNER, REPO, BRANCH, "msg", [
      move("a.md", "a.md"),
    ]);

    expect(result.committed).toBe(false);
    expect(contentsReads).toEqual([]);
    expect(sent).toEqual([]);
  });
});
