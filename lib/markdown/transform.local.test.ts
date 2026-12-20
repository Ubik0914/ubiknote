import { describe, expect, it } from "vitest";

import { transformWikiSyntax } from "@/lib/markdown/transform";
import { LOCAL_BRANCH, LOCAL_OWNER, LOCAL_REPO } from "@/lib/workspace/workspace-ref";

// The GitHub workspace and the local workspace share transformWikiSyntax; for the local
// sentinel it must emit /local/note links, and point embeds at the local media
// path the renderer turns into a blob of the stored bytes.
const localCtx = {
  owner: LOCAL_OWNER,
  repo: LOCAL_REPO,
  ref: LOCAL_BRANCH,
  allPaths: ["Welcome.md", "Folder/Deep Note.md", "diagram.png", ".media/talk.mp3", ".media/paper.pdf"],
};

describe("transformWikiSyntax (local workspace)", () => {
  it("rewrites wiki links to /local/note routes", () => {
    expect(transformWikiSyntax("See [[Welcome]].", localCtx)).toBe(
      "See [Welcome](/local/note/Welcome.md).",
    );
  });

  it("resolves by basename and encodes segments", () => {
    expect(transformWikiSyntax("[[Deep Note]]", localCtx)).toBe(
      "[Deep Note](/local/note/Folder/Deep%20Note.md)",
    );
  });

  it("embeds a stored attachment from the local media path, marked with its kind", () => {
    expect(transformWikiSyntax("![[diagram.png|A diagram]]", localCtx)).toBe(
      "![A diagram](/local/media/diagram.png)",
    );
    expect(transformWikiSyntax("![[talk.mp3]]", localCtx)).toBe(
      '![talk.mp3](/local/media/.media/talk.mp3 "wsd-media:audio")',
    );
    expect(transformWikiSyntax("![[paper.pdf]]", localCtx)).toBe(
      '![paper.pdf](/local/media/.media/paper.pdf "wsd-media:pdf")',
    );
  });

  it("degrades an embed of nothing stored to its text", () => {
    expect(transformWikiSyntax("![[missing.png|Gone]]", localCtx)).toBe("Gone");
  });

  it("still uses GitHub routes/asset URLs for a GitHub workspace", () => {
    const gh = transformWikiSyntax("[[Welcome]] ![[diagram.png]]", {
      owner: "octocat",
      repo: "notes",
      ref: "main",
      allPaths: ["Welcome.md", "diagram.png"],
    });
    expect(gh).toContain("/workspace/note/octocat/notes/Welcome.md");
    expect(gh).toContain("/api/github/asset?owner=octocat");
  });
});
