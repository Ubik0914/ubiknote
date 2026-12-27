import { beforeEach, describe, expect, it, vi } from "vitest";

const checkRepoConnected = vi.fn();
const getFileWithSha = vi.fn();
const commitBatch = vi.fn();

vi.mock("@/lib/security/repo-access", () => ({
  checkRepoConnected: (...args: unknown[]) => checkRepoConnected(...args),
  checkBranchWritable: () => null,
}));
vi.mock("@/lib/github/file", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/github/file")>();
  return { ...actual, getFileWithSha: (...args: unknown[]) => getFileWithSha(...args) };
});
vi.mock("@/lib/github/batch", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/github/batch")>();
  return { ...actual, commitBatch: (...args: unknown[]) => commitBatch(...args) };
});

import { executeMcpTool } from "@/lib/mcp/tools";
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

const SHA = "3dea8d8cf02111888b6de9e632d7345d23ee0c77";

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
  getFileWithSha.mockResolvedValue({ content: "existing\n", sha: SHA });
});

const ops = () => commitBatch.mock.calls[0][5];
const message = () => commitBatch.mock.calls[0][4];

const edit = (edits: unknown[], extra: Record<string, unknown> = {}) =>
  executeMcpTool("edit_notes", { edits, ...extra }, CTX);

describe("edit_notes", () => {
  it("turns every kind of edit into one batch, in order", async () => {
    getFileWithSha.mockResolvedValue({ content: "log\n", sha: SHA });

    await edit([
      { action: "write", path: "New.md", content: "fresh" },
      { action: "append", path: "Log.md", content: "line" },
      { action: "move", from: "Old.md", to: "Moved.md" },
      { action: "delete", path: "Gone.md" },
    ]);

    expect(commitBatch).toHaveBeenCalledTimes(1);
    expect(ops()).toEqual([
      { kind: "put", path: "New.md", content: "fresh" },
      { kind: "put", path: "Log.md", content: "log\n\nline", expectedSha: SHA },
      { kind: "move", oldPath: "Old.md", newPath: "Moved.md" },
      { kind: "delete", path: "Gone.md" },
    ]);
  });

  it("is one commit, not one per note", async () => {
    await edit([
      { action: "write", path: "a.md", content: "1" },
      { action: "write", path: "b.md", content: "2" },
      { action: "write", path: "c.md", content: "3" },
    ]);

    expect(commitBatch).toHaveBeenCalledTimes(1);
    expect(ops()).toHaveLength(3);
  });

  it("uses the caller's message for the history entry", async () => {
    await edit([{ action: "write", path: "a.md", content: "1" }], {
      message: "Split the meeting note",
    });
    expect(message()).toBe("Split the meeting note");
  });

  it("describes the change itself when no message is given", async () => {
    await edit([
      { action: "write", path: "a.md", content: "1" },
      { action: "write", path: "b.md", content: "2" },
    ]);
    expect(message()).toBe("Edit 2 notes");
  });

  it("appends to a note that is not there yet by creating it", async () => {
    getFileWithSha.mockRejectedValue(new Error("404"));

    await edit([{ action: "append", path: "New.md", content: "first" }]);

    expect(ops()).toEqual([
      { kind: "put", path: "New.md", content: "first", ifAbsent: true },
    ]);
  });

  it("reads each appended note once however often it appears", async () => {
    await edit([
      { action: "append", path: "Log.md", content: "a" },
      { action: "append", path: "Log.md", content: "b" },
    ]);

    expect(getFileWithSha).toHaveBeenCalledTimes(1);
  });

  it("stacks two appends to the same note instead of losing the first", async () => {
    // Tree entries apply in order and the last one for a path wins, so the
    // second append has to build on the first rather than on the note as it
    // was read — otherwise "a" would simply vanish.
    getFileWithSha.mockResolvedValue({ content: "start", sha: SHA });

    await edit([
      { action: "append", path: "Log.md", content: "a" },
      { action: "append", path: "Log.md", content: "b" },
    ]);

    const last = ops()[ops().length - 1] as { content: string };
    expect(last.content).toBe("start\n\na\n\nb");
  });

  it("appends onto a write made earlier in the same call", async () => {
    // Writing a note and then adding to it is an obvious thing to ask for in
    // one call, and the obvious implementation drops the write: the append is
    // built from what the note said on the remote — nothing — and lands last.
    getFileWithSha.mockRejectedValue(new Error("404"));

    await edit([
      { action: "write", path: "New.md", content: "# Title" },
      { action: "append", path: "New.md", content: "body" },
    ]);

    const last = ops()[ops().length - 1] as { content: string; ifAbsent?: boolean };
    expect(last.content).toBe("# Title\n\nbody");
    // The guard belongs to the first edit that touched the path; this one is
    // building on the batch, not on the remote.
    expect(last.ifAbsent).toBeUndefined();
  });

  it("appends onto a write even when the note also exists remotely", async () => {
    getFileWithSha.mockResolvedValue({ content: "old text", sha: SHA });

    await edit([
      { action: "write", path: "Note.md", content: "replaced" },
      { action: "append", path: "Note.md", content: "added" },
    ]);

    const [first, second] = ops() as { content: string; expectedSha?: string }[];
    expect(first.content).toBe("replaced");
    // Not "old text\n\nadded" — the write already replaced it.
    expect(second.content).toBe("replaced\n\nadded");
    expect(second.expectedSha).toBeUndefined();
  });

  it("stacks appends onto a note that does not exist yet", async () => {
    getFileWithSha.mockRejectedValue(new Error("404"));

    await edit([
      { action: "append", path: "New.md", content: "a" },
      { action: "append", path: "New.md", content: "b" },
    ]);

    const last = ops()[ops().length - 1] as { content: string };
    expect(last.content).toBe("a\n\nb");
  });

  it("validates the whole list before reading anything", async () => {
    // A bad edit at the end must not leave the earlier ones already read and
    // half-built — the batch is all or nothing, and so is the check.
    const result = await edit([
      { action: "append", path: "Log.md", content: "ok" },
      { action: "write", path: "b.md" },
    ]);

    expect(result.ok).toBe(false);
    expect(result.text).toContain("edit 2");
    expect(getFileWithSha).not.toHaveBeenCalled();
    expect(commitBatch).not.toHaveBeenCalled();
  });

  it("names which edit was wrong", async () => {
    const result = await edit([
      { action: "write", path: "a.md", content: "1" },
      { action: "fly", path: "b.md" },
    ]);

    expect(result.text).toContain("edit 2");
    expect(result.text).toContain("write, append, move or delete");
  });

  it("rejects a path that is not a note", async () => {
    const result = await edit([{ action: "delete", path: "../etc/passwd" }]);
    expect(result.ok).toBe(false);
    expect(commitBatch).not.toHaveBeenCalled();
  });

  it("rejects an empty list and one that is too long", async () => {
    expect((await edit([])).ok).toBe(false);
    const many = Array.from({ length: 51 }, (_, i) => ({
      action: "write",
      path: `n${i}.md`,
      content: "x",
    }));
    const result = await edit(many);
    expect(result.ok).toBe(false);
    expect(result.text).toContain("max 50");
    expect(commitBatch).not.toHaveBeenCalled();
  });
});
