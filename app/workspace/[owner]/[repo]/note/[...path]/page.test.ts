import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ReactElement } from "react";

// The page's data sources, replaced so it can be rendered to its element tree
// here. The components are stubs: what matters is what the page hands them.
const file = vi.hoisted(() => ({ content: "" }));

vi.mock("@/auth", () => ({ auth: async () => ({ user: {} }) }));
vi.mock("@/lib/auth/token", () => ({ getGithubAccessToken: async () => "token" }));
vi.mock("@/lib/security/repo-access", () => ({
  resolveRepoAccess: async () => ({ ok: true, mode: "readwrite", meta: { default_branch: "main" } }),
}));
vi.mock("@/lib/github/tree", () => ({ getTree: async () => ({ tree: [] }) }));
vi.mock("@/lib/github/file", () => ({
  getFileWithSha: async () => ({ content: file.content, sha: "sha" }),
}));
vi.mock("@/lib/github/history", () => ({ lastCommitForPath: async () => "commit" }));
vi.mock("@/components/nav-transition", () => ({ NavTransition: () => null }));
vi.mock("@/components/note-view", () => ({ NoteView: function NoteView() { return null; } }));
vi.mock("@/components/note-aside", () => ({ NoteAside: function NoteAside() { return null; } }));
vi.mock("@/components/canvas-view", () => ({ CanvasView: () => null }));
vi.mock("@/components/html-file-view", () => ({ HtmlFileView: () => null }));
vi.mock("@/components/url-import-run", () => ({ UrlImportRun: () => null }));
vi.mock("@/components/workspace-relogin", () => ({ WorkspaceRelogin: () => null }));
vi.mock("@/components/note-missing", () => ({ NoteMissing: () => null }));
vi.mock("@/components/note-load-error", () => ({ NoteLoadError: () => null }));

import NotePage from "./page";

type Handed = {
  rawBody: string;
  outline: { text: string; line: number }[];
  stats: { words: number; chars: number };
};

async function openNote(content: string): Promise<Handed> {
  file.content = content;
  const page = (await NotePage({
    params: Promise.resolve({ owner: "o", repo: "r", path: ["note.md"] }),
    searchParams: Promise.resolve({}),
  })) as ReactElement<{ children: ReactElement<{ children: ReactElement }>[] }>;
  const [main, aside] = page.props.children;
  return {
    ...(main.props.children.props as Pick<Handed, "rawBody">),
    ...(aside.props as unknown as Pick<Handed, "outline" | "stats">),
  };
}

const logged: unknown[][] = [];
beforeEach(() => {
  logged.length = 0;
  for (const level of ["log", "info", "warn", "error"] as const) {
    vi.spyOn(console, level).mockImplementation((...args) => void logged.push(args));
  }
});
afterEach(() => vi.restoreAllMocks());

describe("NotePage", () => {
  // The note that failed in production: a rule on the first line, then text.
  const unclosed =
    "---\n\n## type: 未整理\n\n| 列 | 値 |\n| --- | --- |\n| a | 1 |\n\n## 次の見出し: x\n\n本文\n";

  it("opens a note whose first --- is never closed, whole and without logging", async () => {
    const page = await openNote(unclosed);
    expect(page.rawBody).toBe(unclosed);
    expect(page.outline.map((h) => h.text)).toEqual(["type: 未整理", "次の見出し: x"]);
    expect(page.stats.chars).toBe(unclosed.length);
    expect(logged).toEqual([]);
  });

  it("keeps the counts and outline when the unclosed text happens to be valid YAML", async () => {
    const content = "---\n\n## 見出し\n";
    const page = await openNote(content);
    expect(page.outline).toHaveLength(1);
    expect(page.stats.chars).toBe(content.length);
  });

  it("writes nothing from a note with broken YAML to the log", async () => {
    const content = "---\nsecret: [未公開\n---\n# 本文\n";
    const page = await openNote(content);
    expect(page.rawBody).toBe(content);
    expect(page.outline.map((h) => h.text)).toEqual(["本文"]);
    expect(logged).toEqual([]);
  });

  it("does not run a ---js block as code", async () => {
    const scope = globalThis as { noteCodeRan?: boolean };
    const content = "---js\n(globalThis.noteCodeRan = true, {})\n---\n本文\n";
    const page = await openNote(content);
    expect(scope.noteCodeRan).toBeUndefined();
    expect(page.rawBody).toBe(content);
  });
});
