import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("./client", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./client")>();
  return { ...actual, githubJson: vi.fn() };
});
vi.mock("./file", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./file")>();
  return { ...actual, getFileSha: vi.fn() };
});

import { githubJson } from "./client";
import { getFileSha } from "./file";
import { BatchStaleError, commitBatch, type BatchOp } from "./batch";

const githubJsonMock = vi.mocked(githubJson);
const getFileShaMock = vi.mocked(getFileSha);

const OWNER = "octocat";
const REPO = "notes";
const BRANCH = "main";
const HEAD = "head-commit";
const BASE_TREE = "base-tree";

/** What the repository holds: path -> blob sha. */
const TREE = { "a.md": "blob-a", "b.md": "blob-b" };

type Sent = { url: string; body: Record<string, unknown> };

function installReads({ truncated = false } = {}) {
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
    throw new Error(`unexpected githubJson call: ${path}`);
  }) as unknown as typeof githubJson);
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

const put = (path: string, expectedSha?: string): BatchOp => ({
  kind: "put",
  path,
  content: "new text",
  ...(expectedSha === undefined ? {} : { expectedSha }),
});

const run = (ops: BatchOp[], opts?: Parameters<typeof commitBatch>[6]) =>
  commitBatch("tok", OWNER, REPO, BRANCH, "msg", ops, opts);

beforeEach(() => {
  vi.clearAllMocks();
  getFileShaMock.mockResolvedValue(null);
});

// A put with no expectedSha replaces whatever is there — that is what the
// browser's own overwrite path wants. With one, the write is refused unless
// the note is still exactly the version it was built from. The MCP connector
// needs that, because it reads, thinks for a while, and only then writes.
describe("commitBatch — the expectedSha guard", () => {
  it("writes when the note is still the version that was read", async () => {
    const sent: Sent[] = [];
    installWrites(sent);
    installReads();

    const result = await run([put("a.md", "blob-a")]);

    expect(result.committed).toBe(true);
    expect(sent.some((s) => s.url.endsWith("/git/blobs"))).toBe(true);
  });

  it("refuses, and writes nothing, when it changed underneath", async () => {
    const sent: Sent[] = [];
    installWrites(sent);
    installReads();

    await expect(run([put("a.md", "blob-a-OLD")])).rejects.toMatchObject({
      name: "BatchStaleError",
      paths: ["a.md"],
      actual: { "a.md": "blob-a" },
    });
    // Before any upload: not even an orphan blob, let alone a commit.
    expect(sent).toEqual([]);
  });

  it("refuses when the note was deleted since it was read", async () => {
    const sent: Sent[] = [];
    installWrites(sent);
    installReads();

    // A guard must not quietly recreate a note somebody removed.
    await expect(run([put("gone.md", "blob-gone")])).rejects.toMatchObject({
      name: "BatchStaleError",
      actual: { "gone.md": null },
    });
    expect(sent).toEqual([]);
  });

  it("refuses to create a note that appeared since, when guarded as new", async () => {
    const sent: Sent[] = [];
    installWrites(sent);
    installReads();

    // "" is how a caller says "there was nothing here" — and there is now.
    await expect(run([put("a.md", "")])).rejects.toBeInstanceOf(BatchStaleError);
    expect(sent).toEqual([]);
  });

  it("still overwrites when no expectedSha is given", async () => {
    // The existing behaviour, unchanged: this is what the browser's explicit
    // overwrite and every unguarded caller relies on.
    const sent: Sent[] = [];
    installWrites(sent);
    installReads();

    const result = await run([put("a.md")]);

    expect(result.committed).toBe(true);
  });

  it("is not switched off by `overwrite`", async () => {
    // `overwrite` means "replace what is there", never "replace somebody
    // else's work" — so it must not disarm a guard the caller asked for.
    const sent: Sent[] = [];
    installWrites(sent);
    installReads();

    await expect(run([put("a.md", "blob-a-OLD")], { overwrite: true })).rejects.toBeInstanceOf(
      BatchStaleError,
    );
    expect(sent).toEqual([]);
  });

  it("asks for the one path when the tree is too large to come back whole", async () => {
    const sent: Sent[] = [];
    installWrites(sent);
    installReads({ truncated: true });
    getFileShaMock.mockResolvedValue("blob-a");

    const result = await run([put("a.md", "blob-a")]);

    expect(getFileShaMock).toHaveBeenCalledWith("tok", OWNER, REPO, "a.md", BRANCH);
    expect(result.committed).toBe(true);
  });

  it("refuses on a truncated tree too, rather than skipping the check", async () => {
    // The point of the fallback: a tree we cannot read whole is a reason to
    // spend one more call, not a reason to let an unverified write through.
    const sent: Sent[] = [];
    installWrites(sent);
    installReads({ truncated: true });
    getFileShaMock.mockResolvedValue("blob-a-NEW");

    await expect(run([put("a.md", "blob-a")])).rejects.toBeInstanceOf(BatchStaleError);
    expect(sent).toEqual([]);
  });

  it("names every stale path in one batch, not just the first", async () => {
    const sent: Sent[] = [];
    installWrites(sent);
    installReads();

    await expect(
      run([put("a.md", "blob-a-OLD"), put("b.md", "blob-b"), put("gone.md", "x")]),
    ).rejects.toMatchObject({ paths: ["a.md", "gone.md"] });
    expect(sent).toEqual([]);
  });
});
