import { beforeEach, describe, expect, it, vi } from "vitest";

const commitBatch = vi.fn();

vi.mock("@/lib/github/batch", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/github/batch")>();
  return { ...actual, commitBatch: (...args: unknown[]) => commitBatch(...args) };
});
vi.mock("@/lib/security/audit", () => ({ auditLog: () => {} }));

import { ensureWorkspaceConfig, workspaceHasConfig } from "@/lib/axisnote/ensure";
import type { GithubRepo, GithubTreeEntry } from "@/lib/github/types";

const META = { id: 7, full_name: "me/notes", default_branch: "main" } as GithubRepo;

function tree(paths: string[]): GithubTreeEntry[] {
  return paths.map((path) => ({ path, type: "blob" }) as GithubTreeEntry);
}

const run = (paths: string[]) =>
  ensureWorkspaceConfig({
    token: "tok",
    owner: "me",
    repo: "notes",
    branch: "main",
    meta: META,
    entries: tree(paths),
  });

const ops = () => commitBatch.mock.calls[0][5];
const message = () => commitBatch.mock.calls[0][4];

beforeEach(() => {
  vi.clearAllMocks();
  commitBatch.mockResolvedValue({
    committed: true,
    commitSha: "c",
    expandedMoves: [],
    expandedDeletes: [],
    skippedPaths: [],
  });
});

describe("the workspace's config directory", () => {
  it("is seeded into a workspace that has none", async () => {
    expect(await run(["Note.md"])).toBe(true);
    expect(ops().map((o: { path: string }) => o.path)).toEqual([
      ".workspace-md/settings.json",
      ".workspace-md/appearance.json",
      ".workspace-md/keybindings.json",
      ".workspace-md/README.md",
    ]);
    expect(message()).toContain(".workspace-md");
  });

  it("is left alone once it is there", async () => {
    expect(await run([".workspace-md/settings.json"])).toBe(false);
    expect(commitBatch).not.toHaveBeenCalled();
  });

  it("renames the old directory rather than seeding beside it", async () => {
    expect(
      await run([".websidian/settings.json", ".websidian/template/Daily.md", "Note.md"]),
    ).toBe(true);
    // Named moves, not one `move-dir`: that expansion skips protected paths,
    // and `settings.json` is one — it would have stayed behind while the
    // templates went on ahead. One commit either way.
    expect(ops()).toEqual([
      {
        kind: "move",
        oldPath: ".websidian/settings.json",
        newPath: ".workspace-md/settings.json",
      },
      {
        kind: "move",
        oldPath: ".websidian/template/Daily.md",
        newPath: ".workspace-md/template/Daily.md",
      },
    ]);
    expect(message()).toBe("Move workspace config into .workspace-md");
  });

  it("will not carry off the app's own .websidian, themes and all", async () => {
    // Opening this repository as a workspace once did exactly that, which
    // broke the build and would have shipped production with no themes. The
    // marker is how the move knows it is standing in the house it was built
    // in; seeding still runs, so the repository gets its own config directory.
    expect(
      await run([
        ".websidian/.app-owned",
        ".websidian/settings.json",
        ".websidian/themes/Kanagawa/theme.css",
        "Note.md",
      ]),
    ).toBe(true);
    expect(ops().every((op: { kind: string }) => op.kind === "put")).toBe(true);
    expect(
      ops().some((op: { path?: string }) => op.path?.startsWith(".websidian/")),
    ).toBe(false);
    expect(message()).toBe("Add .workspace-md config directory");
  });

  it("seeds, rather than moving, when the old directory holds no files", async () => {
    expect(await run([".websidian", "Note.md"])).toBe(true);
    expect(ops()[0].kind).toBe("put");
  });

  it("leaves a file alone when the new place already has one", async () => {
    // What is in the new directory is the version that counts; overwriting it
    // with an older copy from a folder nobody reads is the one unrecoverable
    // thing here.
    expect(await run([".websidian/settings.json", ".workspace-md/settings.json"])).toBe(
      false,
    );
    expect(commitBatch).not.toHaveBeenCalled();
  });

  it("brings the oldest template folder across too", async () => {
    // Nothing reads `.template/` any more, so this move is all that stands
    // between a workspace and templates it already had.
    expect(await run([".template/Daily.md", ".workspace-md/settings.json"])).toBe(true);
    expect(ops()).toEqual([
      {
        kind: "move",
        oldPath: ".template/Daily.md",
        newPath: ".workspace-md/template/Daily.md",
      },
    ]);
  });

  it("does not take a nested file out of the oldest template folder", async () => {
    // Templates were never read from a sub-folder, so one there is somebody's
    // own filing, not a template to adopt.
    expect(await run([".template/work/Daily.md", ".workspace-md/settings.json"])).toBe(
      false,
    );
    expect(commitBatch).not.toHaveBeenCalled();
  });

  it("recognises the directory itself, not only files under it", () => {
    expect(workspaceHasConfig(tree([".workspace-md"]))).toBe(true);
    expect(workspaceHasConfig(tree([".workspace-mdx/settings.json"]))).toBe(false);
  });

  it("stays quiet when the deployment forbids writing the default branch", async () => {
    vi.stubEnv("BLOCK_DEFAULT_BRANCH_WRITES", "true");
    expect(await run(["Note.md"])).toBe(false);
    expect(commitBatch).not.toHaveBeenCalled();
    vi.unstubAllEnvs();
  });

  it("never throws when GitHub refuses", async () => {
    commitBatch.mockRejectedValue(new Error("no write access"));
    expect(await run(["Note.md"])).toBe(false);
  });
});
