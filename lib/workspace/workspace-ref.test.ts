import { describe, expect, it } from "vitest";

import {
  LOCAL_OWNER,
  LOCAL_REPO,
  absoluteNoteUrl,
  isLocalWorkspace,
  noteHref,
  noteHrefPrefix,
  noteHrefPrefixes,
  notePathFromHref,
  workspaceRootHref,
} from "@/lib/workspace/workspace-ref";

describe("isLocalWorkspace", () => {
  it("recognises the reserved local owner/repo", () => {
    expect(isLocalWorkspace(LOCAL_OWNER, LOCAL_REPO)).toBe(true);
    expect(isLocalWorkspace(LOCAL_OWNER)).toBe(true);
  });

  it("does not match real GitHub workspaces", () => {
    expect(isLocalWorkspace("octocat", "notes")).toBe(false);
    // "local" is a valid GitHub login, so it must NOT be treated as the sentinel.
    expect(isLocalWorkspace("local", "local")).toBe(false);
  });
});

describe("workspaceRootHref", () => {
  it("returns /local for the local workspace", () => {
    expect(workspaceRootHref(LOCAL_OWNER, LOCAL_REPO)).toBe("/local");
  });

  it("returns the /workspace path for a GitHub workspace", () => {
    expect(workspaceRootHref("octocat", "my notes")).toBe("/workspace/octocat/my%20notes");
  });
});

describe("noteHref", () => {
  it("builds a /local/note path for the local workspace", () => {
    expect(noteHref(LOCAL_OWNER, LOCAL_REPO, "Folder/My Note.md")).toBe(
      "/local/note/Folder/My%20Note.md",
    );
  });

  it("builds a /workspace note path for a GitHub workspace", () => {
    expect(noteHref("octocat", "notes", "a/b.md")).toBe(
      "/workspace/note/octocat/notes/a/b.md",
    );
  });

  it("encodes the owner and the repo, not just the path", () => {
    expect(noteHref("oct cat", "my notes", "a b.md")).toBe(
      "/workspace/note/oct%20cat/my%20notes/a%20b.md",
    );
  });
});

describe("noteHrefPrefixes", () => {
  it("offers the current shape first, then the one old links are on", () => {
    expect(noteHrefPrefixes("octocat", "notes")).toEqual([
      "/workspace/note/octocat/notes/",
      "/workspace/octocat/notes/note/",
    ]);
  });

  it("has only ever had one shape locally", () => {
    expect(noteHrefPrefixes(LOCAL_OWNER, LOCAL_REPO)).toEqual(["/local/note/"]);
    expect(noteHrefPrefix(LOCAL_OWNER, LOCAL_REPO)).toBe("/local/note/");
  });
});

describe("notePathFromHref", () => {
  it("reads a note out of the current shape", () => {
    expect(notePathFromHref("octocat", "notes", "/workspace/note/octocat/notes/a/b.md")).toBe(
      "a/b.md",
    );
  });

  it("still reads one out of a link written before the move", () => {
    expect(notePathFromHref("octocat", "notes", "/workspace/octocat/notes/note/a/b.md")).toBe(
      "a/b.md",
    );
  });

  it("round-trips what noteHref built, encoding and all", () => {
    for (const path of ["a b.md", "日本語/メモ.md", "folder/one two/three.md"]) {
      expect(notePathFromHref("oct cat", "my notes", noteHref("oct cat", "my notes", path))).toBe(
        path,
      );
    }
  });

  it("reads the local workspace too", () => {
    expect(
      notePathFromHref(LOCAL_OWNER, LOCAL_REPO, "/local/note/Folder/My%20Note.md"),
    ).toBe("Folder/My Note.md");
  });

  it("answers null for an address that names no note here", () => {
    expect(notePathFromHref("octocat", "notes", "/workspace/octocat/notes")).toBeNull();
    expect(notePathFromHref("octocat", "notes", "/workspace/octocat/notes/notes")).toBeNull();
    // Another workspace's note is not this one's.
    expect(notePathFromHref("octocat", "notes", "/workspace/note/someone/else/a.md")).toBeNull();
  });

  it("leaves a malformed escape alone instead of losing the path", () => {
    expect(notePathFromHref("octocat", "notes", "/workspace/note/octocat/notes/100%.md")).toBe(
      "100%.md",
    );
  });

  it("keeps an encoded slash inside its own segment", () => {
    // `a%2Fb.md` is one note whose name contains a slash, not two segments.
    expect(notePathFromHref("octocat", "notes", "/workspace/note/octocat/notes/a%2Fb.md")).toBe(
      "a/b.md",
    );
  });
});

describe("absoluteNoteUrl", () => {
  it("puts the origin in front of the note's own address", () => {
    expect(absoluteNoteUrl("https://example.com", "octocat", "notes", "a/b.md")).toBe(
      `https://example.com${noteHref("octocat", "notes", "a/b.md")}`,
    );
  });

  it("does not double the slash when the origin carries one", () => {
    expect(absoluteNoteUrl("https://example.com/", "octocat", "notes", "b.md")).toBe(
      "https://example.com/workspace/note/octocat/notes/b.md",
    );
  });

  it("keeps the href's own encoding", () => {
    // What is pasted has to be a URL, so the name's spaces and percent stay
    // escaped rather than being handed over raw.
    expect(absoluteNoteUrl("https://x.test", "octocat", "notes", "a b/100%.md")).toBe(
      "https://x.test/workspace/note/octocat/notes/a%20b/100%25.md",
    );
  });
});
