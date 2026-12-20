import { describe, expect, it } from "vitest";

import { normalizeGithubPath } from "@/lib/github/trace";

// The trace is only ever allowed to say what *shape* a request had. Anything
// that names a person, a repository, a branch, a file or a blob has to be gone
// before it reaches a log line.
describe("normalizeGithubPath", () => {
  it("hides owner and repo", () => {
    expect(normalizeGithubPath("/repos/alice/secret-notes")).toBe(
      "/repos/:owner/:repo",
    );
  });

  it("hides the file path, however many segments it has", () => {
    expect(
      normalizeGithubPath("/repos/alice/notes/contents/Private/Therapy/2026.md"),
    ).toBe("/repos/:owner/:repo/contents/:path");
    expect(
      normalizeGithubPath("/repos/a/b/contents/x.md?ref=main"),
      // The key survives (a ref was passed), its value does not (which one).
    ).toBe("/repos/:owner/:repo/contents/:path?ref");
  });

  it("hides branch names and blob SHAs", () => {
    expect(normalizeGithubPath("/repos/a/b/git/trees/my-secret-branch?recursive=1"))
      .toBe("/repos/:owner/:repo/git/trees/:ref?recursive=1");
    expect(normalizeGithubPath("/repos/a/b/git/ref/heads/wip/launch")).toBe(
      "/repos/:owner/:repo/git/ref/heads/:branch",
    );
    expect(normalizeGithubPath("/repos/a/b/git/refs/heads/main")).toBe(
      "/repos/:owner/:repo/git/refs/heads/:branch",
    );
    expect(
      normalizeGithubPath("/repos/a/b/git/blobs/0123456789abcdef0123456789abcdef01234567"),
    ).toBe("/repos/:owner/:repo/git/blobs/:sha");
    expect(
      normalizeGithubPath("/repos/a/b/git/commits/0123456789abcdef0123456789abcdef01234567"),
    ).toBe("/repos/:owner/:repo/git/commits/:sha");
  });

  it("hides the installation id", () => {
    expect(
      normalizeGithubPath("/user/installations/12345678/repositories?per_page=100&page=2"),
    ).toBe("/user/installations/:id/repositories?per_page=100&page=2");
  });

  it("keeps the query parameters that describe shape and drops the rest", () => {
    // `path` and `sha` name the subject; `per_page` describes the request.
    expect(
      normalizeGithubPath("/repos/a/b/commits?sha=main&path=Private/Diary.md&per_page=30"),
    ).toBe("/repos/:owner/:repo/commits?sha&path&per_page=30");
  });

  it("leaves a path with nothing to hide alone", () => {
    expect(normalizeGithubPath("/user/repos?per_page=100")).toBe(
      "/user/repos?per_page=100",
    );
    expect(normalizeGithubPath("/user/installations?per_page=100")).toBe(
      "/user/installations?per_page=100",
    );
  });

  it("catches a loose SHA anywhere in the path", () => {
    expect(
      normalizeGithubPath("/repos/a/b/commits/0123456789abcdef0123456789abcdef01234567/check-runs"),
    ).toBe("/repos/:owner/:repo/commits/:sha/check-runs");
  });
});
