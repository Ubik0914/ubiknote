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

type Sent = { url: string; body: Record<string, unknown> };

/**
 * Stands in for the blob / tree / commit POSTs and the ref PATCH. Each blob
 * upload answers with a sha derived from its content, so a tree entry can be
 * traced back to the op it came from. `failOn` makes one upload reject.
 *
 * `inFlight` records the high-water mark of concurrent uploads.
 */
function installFetch(sent: Sent[], opts: { failOn?: string } = {}) {
  let live = 0;
  const peak = { value: 0 };
  global.fetch = vi.fn(async (url: string, init: RequestInit) => {
    const body = JSON.parse(String(init.body)) as Record<string, unknown>;
    sent.push({ url: String(url), body });
    if (!String(url).endsWith("/git/blobs")) {
      return {
        ok: true,
        json: async () =>
          String(url).includes("/git/trees")
            ? { sha: "new-tree" }
            : { sha: "new-commit" },
        headers: new Headers(),
      } as unknown as Response;
    }
    const content = Buffer.from(String(body.content), "base64").toString("utf-8");
    live += 1;
    peak.value = Math.max(peak.value, live);
    // Yield, so uploads started together overlap here rather than running to
    // completion one at a time.
    await new Promise((r) => setTimeout(r, 5));
    live -= 1;
    if (opts.failOn !== undefined && content === opts.failOn) {
      throw new Error(`upload failed for ${content}`);
    }
    return {
      ok: true,
      json: async () => ({ sha: `blob-${content}` }),
      headers: new Headers(),
    } as unknown as Response;
  }) as unknown as typeof fetch;
  return peak;
}

beforeEach(() => {
  vi.clearAllMocks();
  githubJsonMock.mockImplementation((async (_token: string, path: string) => {
    if (path.includes("/git/ref/heads/")) return { object: { sha: HEAD } };
    if (path.includes("/git/commits/")) {
      return { tree: { sha: BASE_TREE }, parents: [{ sha: "head-parent" }] };
    }
    throw new Error(`unexpected githubJson call: ${path}`);
  }) as unknown as typeof githubJson);
});

const put = (n: number): BatchOp => ({
  kind: "put",
  path: `n${n}.md`,
  content: `c${n}`,
});

describe("commitBatch — uploading blobs", () => {
  it("keeps the tree entries in the order the ops were given", async () => {
    const sent: Sent[] = [];
    installFetch(sent);
    // More ops than one concurrency window holds, so a batch that came back
    // out of order would show up here.
    const ops = [put(1), put(2), put(3), put(4), put(5), put(6), put(7)];

    await commitBatch("tok", OWNER, REPO, BRANCH, "msg", ops);

    const tree = sent.find((s) => s.url.endsWith("/git/trees"))!;
    expect(tree.body.tree).toEqual(
      ops.map((op) => ({
        path: (op as { path: string }).path,
        mode: "100644",
        type: "blob",
        // Each entry must carry the sha of its own content, not a neighbour's.
        sha: `blob-${(op as { content: string }).content}`,
      })),
    );
  });

  it("keeps a put's entry in place among deletes and moves", async () => {
    const sent: Sent[] = [];
    installFetch(sent);
    const ops: BatchOp[] = [
      { kind: "delete", path: "gone.md" },
      put(1),
      { kind: "delete", path: "also-gone.md" },
      put(2),
    ];

    await commitBatch("tok", OWNER, REPO, BRANCH, "msg", ops, {
      overwrite: true,
    });

    const tree = sent.find((s) => s.url.endsWith("/git/trees"))!;
    expect(tree.body.tree).toEqual([
      { path: "gone.md", mode: "100644", type: "blob", sha: null },
      { path: "n1.md", mode: "100644", type: "blob", sha: "blob-c1" },
      { path: "also-gone.md", mode: "100644", type: "blob", sha: null },
      { path: "n2.md", mode: "100644", type: "blob", sha: "blob-c2" },
    ]);
  });

  it("uploads several at once rather than one after another", async () => {
    const sent: Sent[] = [];
    const peak = installFetch(sent);

    await commitBatch("tok", OWNER, REPO, BRANCH, "msg", [
      put(1),
      put(2),
      put(3),
      put(4),
    ]);

    expect(peak.value).toBeGreaterThan(1);
  });

  it("commits nothing at all when one upload fails", async () => {
    const sent: Sent[] = [];
    installFetch(sent, { failOn: "c3" });

    await expect(
      commitBatch("tok", OWNER, REPO, BRANCH, "msg", [
        put(1),
        put(2),
        put(3),
        put(4),
      ]),
    ).rejects.toThrow("upload failed for c3");

    // No tree, no commit, no ref move — the repository is untouched.
    expect(sent.filter((s) => !s.url.endsWith("/git/blobs"))).toEqual([]);
  });
});
