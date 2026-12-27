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
});

const existing = (content: string) =>
  getFileWithSha.mockResolvedValue({ content, sha: SHA });
const missing = () => getFileWithSha.mockRejectedValue(new Error("404"));
const op = () => commitBatch.mock.calls[0][5][0];

const append = (args: Record<string, unknown>) =>
  executeMcpTool("append_note", { path: "Log.md", ...args }, CTX);

describe("append_note", () => {
  it("adds to the end, behind a blank line", async () => {
    existing("# Log\n\nyesterday\n");

    await append({ content: "today" });

    expect(op()).toEqual({
      kind: "put",
      path: "Log.md",
      content: "# Log\n\nyesterday\n\ntoday",
      expectedSha: SHA,
    });
  });

  it("does not stack blank lines onto what the note already ends with", async () => {
    // Appending twice should not drift the spacing wider each time.
    existing("# Log\n\nyesterday\n\n\n");

    await append({ content: "today" });

    expect((op() as { content: string }).content).toBe("# Log\n\nyesterday\n\ntoday");
  });

  it("puts it on the next line when asked", async () => {
    existing("- one");

    await append({ content: "- two", separator: "\n" });

    expect((op() as { content: string }).content).toBe("- one\n- two");
  });

  it("guards the write with the version it just read", async () => {
    // This is the whole safety story: nothing is lost if the note changes
    // between the read above and the write, because the batch is refused.
    existing("a\n");

    await append({ content: "b" });

    expect(op()).toMatchObject({ expectedSha: SHA });
  });

  it("never sends the existing text back through the model", async () => {
    existing("a very long note that the model should never have to carry\n");

    const result = await append({ content: "b" });

    expect(result.ok).toBe(true);
    expect(result.text).not.toContain("very long note");
  });

  it("creates the note when it isn't there, and says so", async () => {
    missing();

    const result = await append({ content: "first line" });

    // `ifAbsent`, not a guard: there is no version to guard against, and a
    // note that appears in between must not be silently overwritten.
    expect(op()).toEqual({
      kind: "put",
      path: "Log.md",
      content: "first line",
      ifAbsent: true,
    });
    expect(result.text).toContain("Create Log.md");
  });

  it("does not open with a blank line when the note is empty", async () => {
    existing("\n\n");

    await append({ content: "first real line" });

    expect((op() as { content: string }).content).toBe("first real line");
  });

  it("rejects a path that is not a note", async () => {
    const result = await executeMcpTool(
      "append_note",
      { path: "../etc/passwd", content: "x" },
      CTX,
    );

    expect(result.ok).toBe(false);
    expect(commitBatch).not.toHaveBeenCalled();
  });

  it("rejects a separator that is not a string", async () => {
    existing("a\n");

    const result = await append({ content: "b", separator: 3 });

    expect(result.ok).toBe(false);
    expect(commitBatch).not.toHaveBeenCalled();
  });

  it("is described to the model as the one to reach for when adding", () => {
    const tool = MCP_TOOLS.find((t) => t.name === "append_note")!;
    expect(tool.description).toMatch(/prefer this over read_note \+ write_note/i);
    expect(tool.inputSchema.required).toEqual(["path", "content"]);
  });
});
