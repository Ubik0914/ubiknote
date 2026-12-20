import { describe, expect, it } from "vitest";

import { archivePathFor, isArchived, unarchivePathFor } from "@/lib/workspace/archive";
import {
  DEFAULT_FOLDERS,
  folderPaths,
  normalizeFolder,
  resolveFolder,
} from "@/lib/workspace/folders";
import type { TreeNode } from "@/lib/workspace/tree";

describe("normalizeFolder", () => {
  it("keeps a plain folder path, tidied", () => {
    expect(normalizeFolder("Work", "")).toBe("Work");
    expect(normalizeFolder("  Work/Notes  ", "")).toBe("Work/Notes");
    expect(normalizeFolder("/Work/Notes/", "")).toBe("Work/Notes");
  });

  it("treats empty as 'wherever you are'", () => {
    expect(normalizeFolder("", "Inbox")).toBe("");
    expect(normalizeFolder("   ", "Inbox")).toBe("");
  });

  it("falls back on anything that isn't a string", () => {
    expect(normalizeFolder(undefined, "Inbox")).toBe("Inbox");
    expect(normalizeFolder(42, "Inbox")).toBe("Inbox");
    expect(normalizeFolder({ folder: "x" }, "Inbox")).toBe("Inbox");
  });

  it("refuses path traversal", () => {
    expect(normalizeFolder("../etc", "Inbox")).toBe("Inbox");
    expect(normalizeFolder("Work/../../etc", "Inbox")).toBe("Inbox");
    expect(normalizeFolder("./Work", "Inbox")).toBe("Inbox");
  });

  it("refuses a root-level dot-directory, except the archive", () => {
    // The write policy carves out `.archive` by exact name and nothing else,
    // so any other dot-directory would only produce notes the server rejects —
    // and a settings file must not be able to widen where the app may write.
    expect(normalizeFolder(".github", "Inbox")).toBe("Inbox");
    expect(normalizeFolder(".old/notes", "Inbox")).toBe("Inbox");
    expect(normalizeFolder(".archive", "Inbox")).toBe(".archive");
    expect(normalizeFolder(".archive/2026", "Inbox")).toBe(".archive/2026");
    // A dot further down is fine — only the root segment is policed here.
    expect(normalizeFolder("Work/.drafts", "Inbox")).toBe("Work/.drafts");
  });
});

describe("resolveFolder", () => {
  it("prefers the setting, and falls back to where you are", () => {
    expect(resolveFolder("Clippings", "Work")).toBe("Clippings");
    expect(resolveFolder("", "Work")).toBe("Work");
    expect(resolveFolder("", "")).toBe("");
  });
});

describe("archive paths with a chosen folder", () => {
  it("defaults to .archive", () => {
    expect(DEFAULT_FOLDERS.archive).toBe(".archive");
    expect(archivePathFor("Work/old.md")).toBe(".archive/Work/old.md");
    expect(isArchived(".archive/Work/old.md")).toBe(true);
    expect(unarchivePathFor(".archive/Work/old.md")).toBe("Work/old.md");
  });

  it("round-trips through whatever folder is chosen", () => {
    const dir = "Archive/2026";
    const archived = archivePathFor("Work/old.md", dir);
    expect(archived).toBe("Archive/2026/Work/old.md");
    expect(isArchived(archived!, dir)).toBe(true);
    expect(unarchivePathFor(archived!, dir)).toBe("Work/old.md");
  });

  it("does not archive twice, and does not un-archive the folder itself", () => {
    const dir = "Archive";
    expect(archivePathFor("Archive/Work/old.md", dir)).toBeNull();
    expect(unarchivePathFor("Archive", dir)).toBeNull();
    // A note outside the chosen folder is not archived, even if it sits in
    // what used to be the archive.
    expect(isArchived(".archive/old.md", dir)).toBe(false);
  });
});

describe("folderPaths", () => {
  const node = (path: string, type: "file" | "dir", children: TreeNode[] = []): TreeNode => ({
    name: path.split("/").pop()!,
    path,
    type,
    isMarkdown: path.endsWith(".md"),
    isImage: false, isHtml: false,
    hasMeta: false,
    children,
  });

  it("lists folders at every depth, and no files", () => {
    const tree = [
      node("top.md", "file"),
      node("Work", "dir", [node("Work/plan.md", "file"), node("Work/old", "dir")]),
      node("Ideas", "dir"),
    ];
    expect(folderPaths(tree)).toEqual(["Ideas", "Work", "Work/old"]);
  });

  it("is empty for a workspace with no folders", () => {
    expect(folderPaths([node("top.md", "file")])).toEqual([]);
  });
});
