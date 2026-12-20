import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("./client", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./client")>();
  return { ...actual, githubJson: vi.fn() };
});

import { githubJson } from "./client";
import { commitBatch } from "./batch";

const githubJsonMock = vi.mocked(githubJson);

const OWNER = "octocat";
const REPO = "notes";
const BRANCH = "main";

const HEAD = "head-commit";
const HEAD_PARENT = "head-parent-commit";
const BASE_TREE = "base-tree";

/** Bodies sent through commitBatch's own fetch-based POST/PATCH helpers. */
type Sent = { url: string; method: string; body: Record<string, unknown> };

function installFetch(sent: Sent[]) {
  global.fetch = vi.fn(async (url: string, init: RequestInit) => {
    const body = JSON.parse(String(init.body)) as Record<string, unknown>;
    sent.push({ url: String(url), method: String(init.method), body });
    // The tree must differ from the base or commitBatch reports "no changes".
    const reply = String(url).includes("/git/trees")
      ? { sha: "new-tree" }
      : { sha: "new-commit" };
    return { ok: true, json: async () => reply } as unknown as Response;
  }) as unknown as typeof fetch;
}

beforeEach(() => {
  vi.clearAllMocks();
  githubJsonMock.mockImplementation((async (_token: string, path: string) => {
    if (path.includes("/git/ref/heads/")) return { object: { sha: HEAD } };
    if (path.includes("/git/commits/")) {
      return { tree: { sha: BASE_TREE }, parents: [{ sha: HEAD_PARENT }] };
    }
    throw new Error(`unexpected githubJson call: ${path}`);
  }) as unknown as typeof githubJson);
});

const OPS = [{ kind: "put" as const, path: "note.md", content: "body" }];

async function run(opts?: Parameters<typeof commitBatch>[6]) {
  const sent: Sent[] = [];
  installFetch(sent);
  const result = await commitBatch("tok", OWNER, REPO, BRANCH, "msg", OPS, opts);
  const commit = sent.find((s) => s.url.endsWith("/git/commits"))!;
  const refUpdate = sent.find((s) => s.method === "PATCH")!;
  return { result, commit, refUpdate };
}

describe("commitBatch — amending the caller's own commit", () => {
  it("appends onto HEAD when no amend target is given", async () => {
    const { result, commit, refUpdate } = await run();
    expect(commit.body.parents).toEqual([HEAD]);
    expect(refUpdate.body).toEqual({ sha: "new-commit" });
    expect(refUpdate.body.force).toBeUndefined();
    expect(result.amended).toBe(false);
  });

  it("replaces the commit when the branch is still exactly there", async () => {
    // Inheriting HEAD's parents — rather than parenting onto HEAD — is what
    // makes this replace the commit instead of stacking beside it, so a rename
    // that follows the note's own autosaves lands in one commit with them.
    const { result, commit } = await run({ amendCommitSha: HEAD });
    expect(commit.body.parents).toEqual([HEAD_PARENT]);
    expect(result.amended).toBe(true);
  });

  it("force-updates the ref when amending, since the tip commit is dropped", async () => {
    const { refUpdate } = await run({ amendCommitSha: HEAD });
    expect(refUpdate.body).toEqual({ sha: "new-commit", force: true });
  });

  it("appends instead when someone else has committed since", async () => {
    // The safety rule: never rewrite a commit that is no longer ours. A stale
    // target must degrade to a plain append, never a force-push over it.
    const { result, commit, refUpdate } = await run({
      amendCommitSha: "a-commit-that-is-no-longer-head",
    });
    expect(commit.body.parents).toEqual([HEAD]);
    expect(refUpdate.body.force).toBeUndefined();
    expect(result.amended).toBe(false);
  });

  it("still applies the batch's own changes on top of the amended commit", async () => {
    // The amended commit's tree stays the base, so its content is preserved and
    // the new ops layer over it rather than replacing the whole tree.
    const sent: Sent[] = [];
    installFetch(sent);
    await commitBatch("tok", OWNER, REPO, BRANCH, "msg", OPS, {
      amendCommitSha: HEAD,
    });
    const tree = sent.find((s) => s.url.endsWith("/git/trees"))!;
    expect(tree.body.base_tree).toBe(BASE_TREE);
  });
});
