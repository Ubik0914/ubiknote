import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// `file-api.ts` is the client's network boundary: every note mutation the UI
// performs is supposed to go through here. #467 turns it from a module of
// `isLocalWorkspace()` branches into a dispatcher over a `WorkspaceBackend`
// interface, so the request each call currently makes — URL, method, body —
// is pinned here first, along with the 401 and 409 handling that callers
// depend on (#477).
//
// The local-workspace half of each branch is exercised by
// `local-store-fs.test.ts` and by the callers' own tests; it needs a browser
// store, so what this file covers is the GitHub side and the branch point.

const redirectToLoginExpired = vi.hoisted(() => vi.fn());
vi.mock("@/lib/auth/callback-url", () => ({ redirectToLoginExpired }));

const {
  BatchApiError,
  apiBatch,
  apiDelete,
  apiGetFile,
  apiReadFile,
  apiRenameNote,
  apiRevert,
  isConflict,
} = await import("@/lib/workspace/file-api");

const fetchMock = vi.fn();

/** The next response `fetch` should hand back. */
function reply(body: unknown, init?: { status?: number }) {
  fetchMock.mockResolvedValueOnce({
    ok: (init?.status ?? 200) < 400,
    status: init?.status ?? 200,
    json: async () => body,
  });
}

/** URL and init of the request made by the call under test. */
function lastRequest(): { url: string; init: RequestInit | undefined } {
  const [url, init] = fetchMock.mock.calls.at(-1) ?? [];
  return { url: String(url), init: init as RequestInit | undefined };
}

function bodyOf(init: RequestInit | undefined): Record<string, unknown> {
  return JSON.parse(String(init?.body));
}

beforeEach(() => {
  fetchMock.mockReset();
  redirectToLoginExpired.mockReset();
  vi.stubGlobal("fetch", fetchMock);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("apiReadFile", () => {
  it("reads a note and its blob SHA, so a later save can detect a clash", async () => {
    reply({ content: "# Hello", sha: "blob-sha" });

    await expect(apiReadFile("octocat", "notes", "main", "A Note.md")).resolves.toEqual({
      content: "# Hello",
      sha: "blob-sha",
    });

    const { url } = lastRequest();
    expect(url).toContain("/api/github/file?");
    expect(url).toContain("owner=octocat");
    expect(url).toContain("repo=notes");
    expect(url).toContain(`path=${encodeURIComponent("A Note.md")}`);
    expect(url).toContain("ref=main");
  });

  it("percent-encodes every parameter", async () => {
    reply({ content: "", sha: "x" });

    await apiReadFile("oct/cat", "note s", "feature/x", "dir/a b.md");

    const { url } = lastRequest();
    expect(url).toContain(`owner=${encodeURIComponent("oct/cat")}`);
    expect(url).toContain(`path=${encodeURIComponent("dir/a b.md")}`);
    expect(url).toContain(`ref=${encodeURIComponent("feature/x")}`);
  });

  it("keeps the HTTP status on failure so callers can branch on it", async () => {
    reply({ error: "Not found" }, { status: 404 });

    const err = await apiReadFile("octocat", "notes", "main", "gone.md").catch((e) => e);
    expect(err).toBeInstanceOf(BatchApiError);
    expect(err.status).toBe(404);
    expect(err.message).toBe("Not found");
  });

  it("sends an expired session back to sign-in", async () => {
    reply({ error: "Unauthorized" }, { status: 401 });

    await apiReadFile("octocat", "notes", "main", "a.md").catch(() => {});
    expect(redirectToLoginExpired).toHaveBeenCalledTimes(1);
  });
});

describe("apiGetFile", () => {
  it("is sugar over apiReadFile that drops the SHA", async () => {
    reply({ content: "body", sha: "s" });
    await expect(apiGetFile("octocat", "notes", "main", "a.md")).resolves.toBe("body");
  });
});

describe("apiDelete", () => {
  it("DELETEs the note and returns the commit that can undo it", async () => {
    reply({ commitSha: "deadbeef" });

    await expect(apiDelete("octocat", "notes", "main", "a.md")).resolves.toEqual({
      commitSha: "deadbeef",
    });

    const { url, init } = lastRequest();
    expect(url).toBe("/api/github/file");
    expect(init?.method).toBe("DELETE");
    expect(bodyOf(init)).toEqual({
      owner: "octocat",
      repo: "notes",
      branch: "main",
      path: "a.md",
    });
  });

  it("surfaces the server's message on failure", async () => {
    reply({ error: "Protected path" }, { status: 403 });

    await expect(apiDelete("octocat", "notes", "main", ".github/x.md")).rejects.toThrow(
      "Protected path",
    );
  });
});

describe("apiBatch", () => {
  it("does nothing at all for an empty operation list", async () => {
    await expect(apiBatch("octocat", "notes", "main", "msg", [])).resolves.toBeUndefined();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("POSTs the operations as one commit", async () => {
    reply({ commitSha: "c0ffee", skipped: [] });

    const result = await apiBatch("octocat", "notes", "main", "Move notes", [
      { kind: "move", oldPath: "a.md", newPath: "b.md" },
      { kind: "delete", path: "c.md" },
    ]);

    expect(result).toEqual({ commitSha: "c0ffee", skipped: [] });
    const { url, init } = lastRequest();
    expect(url).toBe("/api/github/batch");
    expect(init?.method).toBe("POST");
    expect(bodyOf(init)).toEqual({
      owner: "octocat",
      repo: "notes",
      branch: "main",
      message: "Move notes",
      operations: [
        { kind: "move", oldPath: "a.md", newPath: "b.md" },
        { kind: "delete", path: "c.md" },
      ],
      overwrite: false,
    });
  });

  it("passes the overwrite flag through, defaulting it to false", async () => {
    reply({});
    await apiBatch("octocat", "notes", "main", "m", [{ kind: "delete", path: "a.md" }], {
      overwrite: true,
    });
    expect(bodyOf(lastRequest().init).overwrite).toBe(true);
  });

  // A 409 is what makes the UI offer "overwrite?" instead of just failing, so
  // the status has to survive the trip back.
  it("reports a collision as a conflict", async () => {
    reply({ error: "A file already exists at b.md" }, { status: 409 });

    const err = await apiBatch("octocat", "notes", "main", "m", [
      { kind: "move", oldPath: "a.md", newPath: "b.md" },
    ]).catch((e) => e);

    expect(isConflict(err)).toBe(true);
    expect(err.message).toBe("A file already exists at b.md");
  });

  it("does not treat other failures as conflicts", async () => {
    reply({ error: "Rate limited" }, { status: 429 });

    const err = await apiBatch("octocat", "notes", "main", "m", [
      { kind: "delete", path: "a.md" },
    ]).catch((e) => e);

    expect(isConflict(err)).toBe(false);
  });
});

describe("apiRenameNote", () => {
  it("renames server-side so wiki links are rewritten in the same commit", async () => {
    reply({ updatedLinks: 3 });

    await expect(
      apiRenameNote("octocat", "notes", "main", "old.md", "new.md", "Rename"),
    ).resolves.toEqual({ updatedLinks: 3 });

    const { url, init } = lastRequest();
    expect(url).toBe("/api/workspace/rename-note");
    expect(init?.method).toBe("POST");
    expect(bodyOf(init)).toEqual({
      owner: "octocat",
      repo: "notes",
      branch: "main",
      oldPath: "old.md",
      newPath: "new.md",
      message: "Rename",
      overwrite: false,
    });
  });

  it("reports a name collision as a conflict", async () => {
    reply({ error: "A file already exists at new.md" }, { status: 409 });

    const err = await apiRenameNote(
      "octocat",
      "notes",
      "main",
      "old.md",
      "new.md",
      "Rename",
    ).catch((e) => e);

    expect(isConflict(err)).toBe(true);
  });
});

describe("apiRevert", () => {
  it("POSTs the commit to revert", async () => {
    reply({});

    await apiRevert("octocat", "notes", "main", "c0ffee");

    const { url, init } = lastRequest();
    expect(url).toBe("/api/github/revert");
    expect(bodyOf(init)).toEqual({
      owner: "octocat",
      repo: "notes",
      branch: "main",
      commitSha: "c0ffee",
    });
  });

  // Undo is never offered in the local workspace (its mutations return no
  // commit SHA), so this path is unreachable there and defensively a no-op.
  it("is a no-op for the local workspace", async () => {
    await apiRevert("__local__", "__local__", "__local__", "c0ffee");
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
