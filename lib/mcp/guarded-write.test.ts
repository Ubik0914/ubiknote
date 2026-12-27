import { beforeEach, describe, expect, it, vi } from "vitest";

// The workspace half is GitHub, stubbed down to the three things this path
// touches: the repo check, reading a note, and committing.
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

import { BatchStaleError } from "@/lib/github/batch";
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
  getFileWithSha.mockResolvedValue({ content: "# Note\n\nbody\n", sha: SHA });
});

const opsOf = () => commitBatch.mock.calls[0][5];

describe("read_note → write_note, guarded", () => {
  it("reports the version alongside the note, labelled as not part of it", async () => {
    const result = await executeMcpTool("read_note", { path: "Note.md" }, CTX);

    expect(result.ok).toBe(true);
    const [first, blank, ...rest] = result.text.split("\n");
    expect(first).toContain(`version=${SHA}`);
    expect(first).toContain("not part of the note");
    expect(blank).toBe("");
    // The note itself is returned whole and unaltered underneath.
    expect(rest.join("\n")).toBe("# Note\n\nbody\n");
  });

  it("passes the version through to the write as a guard", async () => {
    await executeMcpTool(
      "write_note",
      { path: "Note.md", content: "# Note\n\nedited\n", expected_sha: SHA },
      CTX,
    );

    expect(opsOf()).toEqual([
      { kind: "put", path: "Note.md", content: "# Note\n\nedited\n", expectedSha: SHA },
    ]);
  });

  it("still overwrites when no version is given", async () => {
    // Creating a note, and the deliberate "replace it regardless" case.
    await executeMcpTool("write_note", { path: "New.md", content: "hi\n" }, CTX);

    expect(opsOf()).toEqual([{ kind: "put", path: "New.md", content: "hi\n" }]);
  });

  it("rejects a version that is not a string instead of writing unguarded", async () => {
    const result = await executeMcpTool(
      "write_note",
      { path: "Note.md", content: "x", expected_sha: 42 },
      CTX,
    );

    expect(result.ok).toBe(false);
    // The dangerous failure would be dropping a malformed guard and writing
    // anyway, so nothing may reach commitBatch.
    expect(commitBatch).not.toHaveBeenCalled();
  });

  it("tells the model what to do when the note changed underneath", async () => {
    commitBatch.mockRejectedValue(new BatchStaleError(["Note.md"], { "Note.md": "other-sha" }));

    const result = await executeMcpTool(
      "write_note",
      { path: "Note.md", content: "x", expected_sha: SHA },
      CTX,
    );

    expect(result.ok).toBe(false);
    expect(result.text).toContain("Nothing was written");
    expect(result.text).toContain("changed since you read it");
    expect(result.text).toContain("Read the note again");
  });

  it("says so plainly when the note is gone rather than changed", async () => {
    commitBatch.mockRejectedValue(new BatchStaleError(["Note.md"], { "Note.md": null }));

    const result = await executeMcpTool(
      "write_note",
      { path: "Note.md", content: "x", expected_sha: SHA },
      CTX,
    );

    expect(result.text).toContain("no longer there: Note.md");
  });
});

describe("the tool descriptions", () => {
  // These are the only documentation a connected model ever sees, so they are
  // worth asserting: a guard nothing explains is a guard nothing uses.
  const tool = (name: string) => MCP_TOOLS.find((t) => t.name === name)!;

  it("tells the model the version line is not note content", () => {
    expect(tool("read_note").description).toMatch(/not part of the note/i);
  });

  it("tells the model what expected_sha is for", () => {
    const write = tool("write_note");
    expect(write.description).toMatch(/expected_sha/);
    expect(write.inputSchema.properties).toHaveProperty("expected_sha");
    // Still optional: creating a note has no version to pass.
    expect(write.inputSchema.required).toEqual(["path", "content"]);
  });
});

describe("templates through the connector", () => {
  it("writes one into the template folder", async () => {
    const result = await executeMcpTool(
      "write_note",
      { path: ".workspace-md/template/Daily.md", content: "# {{date}}\n" },
      CTX,
    );
    expect(result.ok).toBe(true);
    expect(opsOf()).toEqual([
      { kind: "put", path: ".workspace-md/template/Daily.md", content: "# {{date}}\n" },
    ]);
  });

  it("refuses the folders templates used to live in", async () => {
    // One template folder, and it is the current one: whatever was in the
    // others was carried across on the workspace's next open.
    for (const path of [".websidian/template/Old.md", ".template/Old.md"]) {
      const result = await executeMcpTool("write_note", { path, content: "x" }, CTX);
      expect(result.ok).toBe(false);
    }
  });

  it("refuses the rest of the config directory, which is the workspace's own", async () => {
    for (const path of [
      ".workspace-md/settings.json",
      ".workspace-md/appearance.json",
      ".workspace-md/templates/Daily.md",
      ".websidian/settings.json",
    ]) {
      const result = await executeMcpTool("write_note", { path, content: "x" }, CTX);
      expect(result.ok).toBe(false);
    }
    expect(commitBatch).not.toHaveBeenCalled();
  });

  it("says in its own description how a template is made", () => {
    const write = MCP_TOOLS.find((t) => t.name === "write_note");
    expect(write?.description).toContain(".workspace-md/template/");
    expect(write?.description).toContain("{{date}}");
  });
});
