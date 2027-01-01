import { beforeEach, describe, expect, it, vi } from "vitest";

const files = new Map<string, string>();
const commitBatch = vi.fn();

vi.mock("@/lib/security/repo-access", () => ({
  checkRepoConnected: async () => ({
    ok: true,
    meta: { id: 7, full_name: "me/notes", default_branch: "main" },
  }),
  checkBranchWritable: () => null,
}));
vi.mock("@/lib/github/tree", () => ({
  getTree: async () => ({
    tree: [...files.keys()].map((path) => ({ type: "blob", path, sha: `sha-${path}` })),
  }),
}));
vi.mock("@/lib/github/file", () => ({
  getFileContent: async (_t: string, _o: string, _r: string, path: string) => {
    const text = files.get(path);
    if (text === undefined) throw new Error("Not Found");
    return text;
  },
  getFileWithSha: async () => {
    throw new Error("Not Found");
  },
}));
vi.mock("@/lib/github/bulk-read", () => ({
  readManyFiles: async (_t: string, _o: string, _r: string, _b: string, paths: string[]) =>
    new Map(
      paths.flatMap((p) => {
        const content = files.get(p);
        return content === undefined ? [] : [[p, { content, sha: `sha-${p}` }] as const];
      }),
    ),
}));
vi.mock("@/lib/github/batch", () => ({
  commitBatch: (...a: unknown[]) => commitBatch(...a),
  BatchConflictError: class extends Error {},
  BatchStaleError: class extends Error {},
}));
vi.mock("@/lib/protocols/github-store", async () => {
  const { memoryStore } = await import("@/lib/protocols/service");
  return { githubProtocolStore: () => memoryStore() };
});

import { GUIDE_POINTER } from "@/lib/mcp/instructions";
import { executeMcpTool, mcpInstructions } from "@/lib/mcp/tools";
import type { AccessGrant } from "@/lib/oauth/tokens";

const grant = { sub: "1", login: "me", gh: "t", workspace: "me/notes", workspaceId: 7 } as AccessGrant;
const guide = () => executeMcpTool("get_workspace_guide", {}, { grant, ip: null, userAgent: null });

beforeEach(() => {
  files.clear();
  commitBatch.mockReset();
});

describe("get_workspace_guide", () => {
  it("describes the workspace from its settings, notes and templates, and writes nothing", async () => {
    files.set(
      ".workspace-md/settings.json",
      JSON.stringify({ noteFolder: "Notes", propertyKeys: [{ key: "rating", kind: "choice", choices: ["A", "B"] }] }),
    );
    for (let i = 0; i < 12; i += 1) {
      files.set(`Books/${i}.md`, `---\ntype: book\nauthor: x\nstatus: reading\ntags: [novel]\n---\n`);
    }
    files.set(".archive/old.md", "---\ntype: retired\ntags: [gone]\n---\n");
    files.set(".workspace-md/template/Book.md", "---\ntype: book\n---\n");

    const { ok, text } = await guide();
    expect(ok).toBe(true);
    // All twelve are counted, though only some were read for their keys.
    expect(text).toContain("| book | 12 | author, status, tags | reading | Books/ | .workspace-md/template/Book.md |");
    expect(text).toContain("novel (12)");
    expect(text).toContain("| `rating` | one of: A, B |");
    expect(text).toContain("- New notes: `Notes/`");
    expect(text).not.toMatch(/retired|gone/);
    expect(commitBatch).not.toHaveBeenCalled();
  });

  it("still answers for an empty workspace", async () => {
    const { ok, text } = await guide();
    expect(ok).toBe(true);
    expect(text).toContain("No note has a `type` yet.");
    expect(text).toContain("| `title` |");
  });
});

describe("the guide at connect time", () => {
  it("is pointed to without any rules, and ahead of them when there are some", async () => {
    expect(await mcpInstructions(grant)).toBe(GUIDE_POINTER);
    files.set("CLAUDE.md", "- use nouns");
    const text = await mcpInstructions(grant);
    expect(text?.startsWith(GUIDE_POINTER)).toBe(true);
    expect(text).toContain("- use nouns");
  });
});
