import { beforeEach, describe, expect, it, vi } from "vitest";

const checkRepoConnected = vi.fn();
const recentCommitsForPath = vi.fn();
const revertCommit = vi.fn();

vi.mock("@/lib/security/repo-access", () => ({
  checkRepoConnected: (...args: unknown[]) => checkRepoConnected(...args),
  checkBranchWritable: () => null,
}));
vi.mock("@/lib/github/history", () => ({
  recentCommitsForPath: (...args: unknown[]) => recentCommitsForPath(...args),
}));
vi.mock("@/lib/github/revert", () => ({
  revertCommit: (...args: unknown[]) => revertCommit(...args),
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

const COMMIT = "0123456789abcdef0123456789abcdef01234567";

beforeEach(() => {
  vi.clearAllMocks();
  checkRepoConnected.mockResolvedValue({
    ok: true,
    meta: { id: 7, full_name: "me/notes", default_branch: "main" },
  });
  recentCommitsForPath.mockResolvedValue([
    { sha: COMMIT, message: "Update Note.md", author: "someone", date: "2026-01-02T03:04:05Z" },
  ]);
  revertCommit.mockResolvedValue({
    committed: true,
    commitSha: "undo-commit",
    reverted: [
      { path: "Note.md", action: "restore" },
      { path: "Added.md", action: "delete" },
    ],
  });
});

describe("note_history", () => {
  it("lists each change with its id, message, author and date", async () => {
    const result = await executeMcpTool("note_history", { path: "Note.md" }, CTX);

    expect(result.ok).toBe(true);
    expect(result.text).toBe(`${COMMIT}  Update Note.md — someone — 2026-01-02T03:04:05Z`);
  });

  it("defaults to ten and passes a limit through", async () => {
    await executeMcpTool("note_history", { path: "Note.md" }, CTX);
    expect(recentCommitsForPath.mock.calls[0][5]).toBe(10);

    vi.clearAllMocks();
    recentCommitsForPath.mockResolvedValue([]);
    await executeMcpTool("note_history", { path: "Note.md", limit: 3 }, CTX);
    expect(recentCommitsForPath.mock.calls[0][5]).toBe(3);
  });

  it("says so plainly when there is no recorded history", async () => {
    recentCommitsForPath.mockResolvedValue([]);
    const result = await executeMcpTool("note_history", { path: "Note.md" }, CTX);
    expect(result.text).toBe("No recorded changes to Note.md.");
  });

  it("rejects a path that is not a note", async () => {
    const result = await executeMcpTool("note_history", { path: "../etc/passwd" }, CTX);
    expect(result.ok).toBe(false);
    expect(recentCommitsForPath).not.toHaveBeenCalled();
  });
});

describe("undo_change", () => {
  it("reports what it put back and what it took away again", async () => {
    // A change can touch more than the note it was looked up from, so the
    // reply has to say what actually moved rather than let the model assume.
    const result = await executeMcpTool("undo_change", { change: COMMIT }, CTX);

    expect(result.ok).toBe(true);
    expect(result.text).toContain("put back: Note.md");
    expect(result.text).toContain("removed again: Added.md");
  });

  it("says nothing was needed when the change is already undone", async () => {
    revertCommit.mockResolvedValue({ committed: false, reverted: [] });

    const result = await executeMcpTool("undo_change", { change: COMMIT }, CTX);

    expect(result.ok).toBe(true);
    expect(result.text).toContain("already undone");
  });

  it("refuses anything that is not a change id", async () => {
    for (const change of ["", "not-a-sha", "../../etc", 42, "zzzz"]) {
      const result = await executeMcpTool("undo_change", { change }, CTX);
      expect(result.ok).toBe(false);
    }
    expect(revertCommit).not.toHaveBeenCalled();
  });

  it("accepts a short id as well as a full one", async () => {
    await executeMcpTool("undo_change", { change: "0123456" }, CTX);
    expect(revertCommit).toHaveBeenCalled();
  });
});
