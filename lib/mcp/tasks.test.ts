import { beforeEach, describe, expect, it, vi } from "vitest";

const checkRepoConnected = vi.fn();
const getFileWithSha = vi.fn();
const commitBatch = vi.fn();
const scanWorkspaceTasks = vi.fn();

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
vi.mock("@/lib/workspace/task-scan", () => ({
  scanWorkspaceTasks: (...args: unknown[]) => scanWorkspaceTasks(...args),
}));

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
const NOTE = ["# Plan", "", "- [ ] ship it", "- [x] write it", "not a task"].join("\n");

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
  getFileWithSha.mockResolvedValue({ content: NOTE, sha: SHA });
  scanWorkspaceTasks.mockResolvedValue({
    tasks: [
      { path: "Plan.md", line: 3, checked: false, text: "ship it" },
      { path: "Plan.md", line: 4, checked: true, text: "write it" },
    ],
    folders: [{ dir: "", explicit: "include", effective: "include" }],
    truncated: false,
  });
});

const op = () => commitBatch.mock.calls[0][5][0];

describe("list_tasks", () => {
  it("lists the open ones with their note and line", async () => {
    const result = await executeMcpTool("list_tasks", {}, CTX);

    expect(result.ok).toBe(true);
    expect(result.text).toBe("[ ] Plan.md:3  ship it");
  });

  it("includes finished ones when asked", async () => {
    const result = await executeMcpTool("list_tasks", { include_done: true }, CTX);

    expect(result.text).toContain("[ ] Plan.md:3  ship it");
    expect(result.text).toContain("[x] Plan.md:4  write it");
  });

  it("distinguishes 'nothing outstanding' from 'nothing opted in'", async () => {
    // Reporting "no open tasks" to somebody whose notes are simply not
    // scanned would be a confident wrong answer.
    scanWorkspaceTasks.mockResolvedValue({
      tasks: [],
      folders: [{ dir: "", explicit: null, effective: null }],
      truncated: false,
    });

    const result = await executeMcpTool("list_tasks", {}, CTX);
    expect(result.text).toContain("task scanning");
    expect(result.text).not.toBe("No open tasks.");
  });

  it("says 'no open tasks' when scanning is on and there are none", async () => {
    scanWorkspaceTasks.mockResolvedValue({
      tasks: [],
      folders: [{ dir: "", explicit: "include", effective: "include" }],
      truncated: false,
    });

    expect((await executeMcpTool("list_tasks", {}, CTX)).text).toBe("No open tasks.");
  });

  it("says when the scan was cut short rather than looking complete", async () => {
    scanWorkspaceTasks.mockResolvedValue({
      tasks: [{ path: "a.md", line: 1, checked: false, text: "x" }],
      folders: [],
      truncated: true,
    });

    expect((await executeMcpTool("list_tasks", {}, CTX)).text).toContain("partial");
  });
});

describe("complete_task", () => {
  it("ticks the one line and leaves the rest alone", async () => {
    await executeMcpTool("complete_task", { path: "Plan.md", line: 3 }, CTX);

    expect(op()).toEqual({
      kind: "put",
      path: "Plan.md",
      content: ["# Plan", "", "- [x] ship it", "- [x] write it", "not a task"].join("\n"),
      expectedSha: SHA,
    });
  });

  it("un-ticks when asked", async () => {
    await executeMcpTool("complete_task", { path: "Plan.md", line: 4, done: false }, CTX);

    expect((op() as { content: string }).content).toContain("- [ ] write it");
  });

  it("refuses a line that is not a task", async () => {
    // A stale line number from a list taken before the note changed. Flipping
    // whatever is on that line now would corrupt it.
    const result = await executeMcpTool("complete_task", { path: "Plan.md", line: 5 }, CTX);

    expect(result.ok).toBe(false);
    expect(result.text).toContain("not a task");
    expect(commitBatch).not.toHaveBeenCalled();
  });

  it("guards the write with the version it read", async () => {
    await executeMcpTool("complete_task", { path: "Plan.md", line: 3 }, CTX);
    expect(op()).toMatchObject({ expectedSha: SHA });
  });

  it("does not commit when the task is already in that state", async () => {
    const result = await executeMcpTool("complete_task", { path: "Plan.md", line: 4 }, CTX);

    expect(result.ok).toBe(true);
    expect(result.text).toContain("Already done");
    expect(commitBatch).not.toHaveBeenCalled();
  });

  it("rejects a line number that is not a positive integer", async () => {
    for (const line of [0, -1, 1.5, "3"]) {
      const result = await executeMcpTool("complete_task", { path: "Plan.md", line }, CTX);
      expect(result.ok).toBe(false);
    }
    expect(commitBatch).not.toHaveBeenCalled();
  });

  it("says plainly when the note is not there", async () => {
    getFileWithSha.mockRejectedValue(new Error("404"));

    const result = await executeMcpTool("complete_task", { path: "Gone.md", line: 1 }, CTX);

    expect(result.ok).toBe(false);
    expect(result.text).toContain("no note at Gone.md");
  });
});
