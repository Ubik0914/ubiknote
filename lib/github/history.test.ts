import { afterEach, describe, expect, it, vi } from "vitest";

import { commitsSincePath, lastCommitForPath } from "@/lib/github/history";

// The module reaches GitHub through `githubJson`; the shapes below are the
// parts of a real `GET /repos/{o}/{r}/commits?path=…` reply this reads.
const { githubJson } = vi.hoisted(() => ({ githubJson: vi.fn() }));
vi.mock("@/lib/github/client", () => ({ githubJson }));

function entry(sha: string, message = "Update Note.md", login = "someone") {
  return {
    sha,
    commit: {
      message,
      author: { name: "Some One", date: "2026-09-24T00:00:00Z" },
    },
    author: { login },
  };
}

afterEach(() => githubJson.mockReset());

describe("commitsSincePath", () => {
  it("reports nothing when the base is the latest commit", async () => {
    githubJson.mockResolvedValue([entry("c2"), entry("c1")]);
    expect(
      await commitsSincePath("t", "o", "r", "main", "Note.md", "c2"),
    ).toEqual({ known: true, newer: [] });
  });

  it("names what landed since, newest first", async () => {
    githubJson.mockResolvedValue([
      entry("c3", "Edit from the other device", "other-device"),
      entry("c2", "Fix a typo", "me"),
      entry("c1"),
    ]);
    const result = await commitsSincePath("t", "o", "r", "main", "Note.md", "c1");
    expect(result.known).toBe(true);
    expect(result.newer.map((c) => c.sha)).toEqual(["c3", "c2"]);
    expect(result.newer[0]).toEqual({
      sha: "c3",
      message: "Edit from the other device",
      author: "other-device",
      date: "2026-09-24T00:00:00Z",
    });
  });

  it("keeps only the first line of a commit message", async () => {
    githubJson.mockResolvedValue([
      entry("c2", "Short summary\n\nA long body nobody wants in a dialog."),
      entry("c1"),
    ]);
    const { newer } = await commitsSincePath("t", "o", "r", "main", "Note.md", "c1");
    expect(newer[0].message).toBe("Short summary");
  });

  it("admits when it cannot find the base at all", async () => {
    // Older than the lookback, on another branch, or gc'd after an amend. The
    // caller must not refuse a save over this — it falls back to the blob
    // guard instead.
    githubJson.mockResolvedValue([entry("c9"), entry("c8")]);
    expect(
      await commitsSincePath("t", "o", "r", "main", "Note.md", "ancient"),
    ).toEqual({ known: false, newer: [] });
  });

  it("admits it for an empty history too", async () => {
    githubJson.mockResolvedValue([]);
    expect(
      await commitsSincePath("t", "o", "r", "main", "Note.md", "c1"),
    ).toEqual({ known: false, newer: [] });
  });

  it("asks for the path on the branch, not the whole repo", async () => {
    githubJson.mockResolvedValue([entry("c1")]);
    await commitsSincePath("t", "o", "r", "release", "dir/My Note.md", "c1");
    const url = String(githubJson.mock.calls[0][1]);
    expect(url.startsWith("/repos/o/r/commits?")).toBe(true);
    // Assert what the server will actually read back, not one particular
    // spelling of the escaping — a slash and a space both have to survive.
    const query = new URLSearchParams(url.slice(url.indexOf("?") + 1));
    expect(query.get("sha")).toBe("release");
    expect(query.get("path")).toBe("dir/My Note.md");
  });

  it("falls back to the committer when there is no author", async () => {
    githubJson.mockResolvedValue([
      {
        sha: "c2",
        commit: { message: "m", committer: { name: "CI", date: "2026-01-01T00:00:00Z" } },
      },
      entry("c1"),
    ]);
    const { newer } = await commitsSincePath("t", "o", "r", "main", "Note.md", "c1");
    expect(newer[0].author).toBe("CI");
    expect(newer[0].date).toBe("2026-01-01T00:00:00Z");
  });
});

describe("lastCommitForPath", () => {
  it("returns the newest commit for the path", async () => {
    githubJson.mockResolvedValue([entry("c7")]);
    expect(await lastCommitForPath("t", "o", "r", "main", "Note.md")).toBe("c7");
  });

  it("returns null for a path with no history", async () => {
    githubJson.mockResolvedValue([]);
    expect(await lastCommitForPath("t", "o", "r", "main", "New.md")).toBeNull();
  });
});
