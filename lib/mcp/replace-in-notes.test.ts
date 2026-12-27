import { beforeEach, describe, expect, it, vi } from "vitest";

const checkRepoConnected = vi.fn();
const getFileWithSha = vi.fn();
const getTree = vi.fn();
const commitBatch = vi.fn();
const readManyFiles = vi.fn();

vi.mock("@/lib/security/repo-access", () => ({
  checkRepoConnected: (...args: unknown[]) => checkRepoConnected(...args),
  checkBranchWritable: () => null,
}));
vi.mock("@/lib/github/file", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/github/file")>();
  return { ...actual, getFileWithSha: (...args: unknown[]) => getFileWithSha(...args) };
});
vi.mock("@/lib/github/tree", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/github/tree")>();
  return { ...actual, getTree: (...args: unknown[]) => getTree(...args) };
});
vi.mock("@/lib/github/bulk-read", () => ({
  readManyFiles: (...args: unknown[]) => readManyFiles(...args),
}));
vi.mock("@/lib/github/batch", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/github/batch")>();
  return { ...actual, commitBatch: (...args: unknown[]) => commitBatch(...args) };
});

import { executeMcpTool, MCP_TOOLS } from "@/lib/mcp/tools";
import type { AccessGrant } from "@/lib/oauth/tokens";

const CTX = {
  grant: {
    sub: "42",
    login: "someone",
    gh: "gh-token",
    workspace: "me/notes",
    workspaceId: 7,
  } as AccessGrant,
  ip: "203.0.113.9",
  userAgent: "test-client",
};

/** A workspace of notes, by path, with a SHA derived from the path. */
function workspace(notes: Record<string, string>, { truncated = false } = {}) {
  getTree.mockResolvedValue({
    truncated,
    tree: Object.keys(notes).map((path) => ({ path, type: "blob" })),
  });
  getFileWithSha.mockImplementation(async (_gh, _o, _r, path: string) => {
    if (!(path in notes)) throw new Error("not found");
    return { content: notes[path], sha: `sha-${path}` };
  });
}

/** The bulk read answers for these paths; anything else falls back per path. */
function bulkHas(notes: Record<string, string>) {
  readManyFiles.mockResolvedValue(
    new Map(Object.entries(notes).map(([path, content]) => [path, { content, sha: `sha-${path}` }])),
  );
}

const ops = () => commitBatch.mock.calls[0][5];
const message = () => commitBatch.mock.calls[0][4];

const run = (input: Record<string, unknown>) =>
  executeMcpTool("replace_in_notes", input, CTX);

beforeEach(() => {
  vi.clearAllMocks();
  checkRepoConnected.mockResolvedValue({
    ok: true,
    meta: { id: 7, full_name: "me/notes", default_branch: "main" },
  });
  commitBatch.mockResolvedValue({
    committed: true,
    commitSha: "new-commit",
    expandedMoves: [],
    expandedDeletes: [],
    skippedPaths: [],
  });
  // Default: the batched read brings back nothing, so every test below is
  // exercising the one-at-a-time fallback unless it says otherwise.
  readManyFiles.mockResolvedValue(new Map());
});

describe("replace_in_notes", () => {
  it("is advertised to the client", () => {
    expect(MCP_TOOLS.map((t) => t.name)).toContain("replace_in_notes");
  });

  it("rewrites every note that matched, in one commit", async () => {
    workspace({
      "A.md": "uses #old here and #old there\n",
      "B.md": "nothing to see\n",
      "C.md": "#old\n",
    });

    const result = await run({ find: "#old", replace: "#new" });

    expect(result.ok).toBe(true);
    expect(commitBatch).toHaveBeenCalledTimes(1);
    expect(ops()).toEqual([
      { kind: "put", path: "A.md", content: "uses #new here and #new there\n", expectedSha: "sha-A.md" },
      { kind: "put", path: "C.md", content: "#new\n", expectedSha: "sha-C.md" },
    ]);
    expect(result.text).toContain("Replaced 3 occurrences in 2 of 3 notes.");
  });

  it("guards each write with the version it read", async () => {
    workspace({ "A.md": "#old\n" });
    await run({ find: "#old", replace: "#new" });
    // Between the read and the commit someone else may have written; the guard
    // is what turns that into a rejection rather than a silent overwrite.
    expect(ops()[0].expectedSha).toBe("sha-A.md");
  });

  it("commits nothing on a dry run, and says what it would do", async () => {
    workspace({ "A.md": "#old\n" });
    const result = await run({ find: "#old", replace: "#new", dry_run: true });
    expect(commitBatch).not.toHaveBeenCalled();
    expect(result.ok).toBe(true);
    expect(result.text).toContain("Would replace 1 occurrence in 1 of 1 note.");
  });

  it("commits nothing when nothing matched", async () => {
    workspace({ "A.md": "body\n" });
    const result = await run({ find: "#old", replace: "#new" });
    expect(commitBatch).not.toHaveBeenCalled();
    expect(result.text).toBe("Nothing matched in 1 note.");
  });

  it("narrows to a folder", async () => {
    workspace({ "Notes/A.md": "#old\n", "Other/B.md": "#old\n" });
    await run({ find: "#old", replace: "#new", under: "Notes" });
    expect(ops().map((o: { path: string }) => o.path)).toEqual(["Notes/A.md"]);
  });

  it("narrows to named notes, and refuses a path it may not touch", async () => {
    workspace({ "A.md": "#old\n", "B.md": "#old\n" });
    await run({ find: "#old", replace: "#new", paths: ["B.md"] });
    expect(ops().map((o: { path: string }) => o.path)).toEqual(["B.md"]);

    const bad = await run({ find: "x", replace: "y", paths: ["../escape.md"] });
    expect(bad.ok).toBe(false);
    expect(getTree).toHaveBeenCalledTimes(1); // the bad call never got that far
  });

  it("leaves protected paths and non-notes alone", async () => {
    workspace({
      "A.md": "#old\n",
      ".websidian/settings.json": "#old",
      "image.png": "#old",
    });
    await run({ find: "#old", replace: "#new" });
    expect(ops().map((o: { path: string }) => o.path)).toEqual(["A.md"]);
  });

  it("refuses a pattern that will not compile, before reading anything", async () => {
    workspace({ "A.md": "x\n" });
    const result = await run({ find: "(", replace: "y", regex: true });
    expect(result.ok).toBe(false);
    expect(result.text).toContain("not a valid regular expression");
    expect(getTree).not.toHaveBeenCalled();
  });

  it("refuses a conversion wider than one commit may carry", async () => {
    const many: Record<string, string> = {};
    for (let i = 0; i < 201; i += 1) many[`N${i}.md`] = "#old\n";
    workspace(many);
    const result = await run({ find: "#old", replace: "#new" });
    expect(result.ok).toBe(false);
    expect(result.text).toContain("more than one call may commit");
    expect(commitBatch).not.toHaveBeenCalled();
  });

  it("skips a note it cannot read rather than failing the conversion", async () => {
    getTree.mockResolvedValue({
      truncated: false,
      tree: [{ path: "A.md", type: "blob" }, { path: "Gone.md", type: "blob" }],
    });
    getFileWithSha.mockImplementation(async (_gh, _o, _r, path: string) => {
      if (path === "Gone.md") throw new Error("404");
      return { content: "#old\n", sha: "sha-A.md" };
    });
    const result = await run({ find: "#old", replace: "#new" });
    expect(result.ok).toBe(true);
    expect(ops().map((o: { path: string }) => o.path)).toEqual(["A.md"]);
  });

  it("takes a commit message, and writes one when it isn't given", async () => {
    workspace({ "A.md": "#old\n" });
    await run({ find: "#old", replace: "#new", message: "Rename the tag" });
    expect(message()).toBe("Rename the tag");

    vi.clearAllMocks();
    commitBatch.mockResolvedValue({ committed: true, commitSha: "c", expandedMoves: [], expandedDeletes: [], skippedPaths: [] });
    checkRepoConnected.mockResolvedValue({
      ok: true,
      meta: { id: 7, full_name: "me/notes", default_branch: "main" },
    });
    workspace({ "A.md": "#old\n" });
    await run({ find: "#old", replace: "#new" });
    expect(message()).toBe("Replace in 1 note");
  });

  it("reads in one batch when the batched read can answer", async () => {
    const notes = { "A.md": "#old\n", "B.md": "#old\n" };
    workspace(notes);
    bulkHas(notes);
    await run({ find: "#old", replace: "#new" });
    // The whole point: no per-note reads at all.
    expect(getFileWithSha).not.toHaveBeenCalled();
    expect(ops().map((o: { path: string }) => o.path)).toEqual(["A.md", "B.md"]);
    expect(ops()[0].expectedSha).toBe("sha-A.md");
  });

  it("reads the rest one at a time when the batch came back short", async () => {
    workspace({ "A.md": "#old\n", "B.md": "#old\n" });
    bulkHas({ "A.md": "#old\n" });
    await run({ find: "#old", replace: "#new" });
    expect(getFileWithSha).toHaveBeenCalledTimes(1);
    expect(getFileWithSha.mock.calls[0][3]).toBe("B.md");
    expect(ops().map((o: { path: string }) => o.path)).toEqual(["A.md", "B.md"]);
  });

  it("falls back to reading one at a time when the batch is refused", async () => {
    workspace({ "A.md": "#old\n" });
    readManyFiles.mockRejectedValue(new Error("GraphQL disabled"));
    const result = await run({ find: "#old", replace: "#new" });
    expect(result.ok).toBe(true);
    expect(ops().map((o: { path: string }) => o.path)).toEqual(["A.md"]);
  });

  it("rejects a find that is not a string before anything else", async () => {
    const result = await run({ find: 7, replace: "x" });
    expect(result.ok).toBe(false);
    expect(getTree).not.toHaveBeenCalled();
  });
});
