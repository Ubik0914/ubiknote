import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// The GitHub backend is the one place the workspace's route names live now
// (#467). These pin the requests it makes and how a failure comes back, so a
// component that used to fetch a route itself gets the same answer through
// lib/workspace/file-api.ts.

const redirectToLoginExpired = vi.hoisted(() => vi.fn());
vi.mock("@/lib/auth/callback-url", () => ({ redirectToLoginExpired }));
vi.mock("@/lib/workspace/outbox", () => ({
  dropQueuedEdit: vi.fn(),
  isNetworkFailure: () => false,
  queueEdit: vi.fn(),
}));

const { githubBackend } = await import("@/lib/workspace/backend-github");
const { BatchApiError } = await import("@/lib/workspace/backend-types");

const TARGET = { owner: "octocat", repo: "notes", branch: "main" };
const fetchMock = vi.fn();

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(() => vi.unstubAllGlobals());

function reply(status: number, body: unknown) {
  fetchMock.mockResolvedValueOnce(Response.json(body, { status }));
}

describe("uploadAsset", () => {
  it("posts the image to the upload route", async () => {
    reply(200, { ok: true });
    await githubBackend.uploadAsset(TARGET, "img/a.png", "AAAA");
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("/api/github/upload");
    expect(JSON.parse(init.body)).toEqual({ ...TARGET, path: "img/a.png", contentBase64: "AAAA" });
  });

  it("sends a signed-out user to sign in and reports 401", async () => {
    reply(401, { error: "Unauthorized" });
    const error = await githubBackend.uploadAsset(TARGET, "a.png", "AAAA").catch((e) => e);
    expect(error).toBeInstanceOf(BatchApiError);
    expect(error.status).toBe(401);
    expect(redirectToLoginExpired).toHaveBeenCalled();
  });
});

describe("saveSettings", () => {
  it("carries the route's own message on failure", async () => {
    reply(403, { error: "Direct push to the default branch is not allowed" });
    const error = await githubBackend.saveSettings(TARGET, { beta: true }, undefined).catch((e) => e);
    expect(error.message).toBe("Direct push to the default branch is not allowed");
    expect(error.status).toBe(403);
  });
});

describe("reads", () => {
  it("lists recent files from the recent-files route", async () => {
    reply(200, { files: { "a.md": "2026-12-01T00:00:00Z" } });
    await expect(githubBackend.recentFiles("octocat", "notes")).resolves.toEqual({
      "a.md": "2026-12-01T00:00:00Z",
    });
    expect(fetchMock.mock.calls[0][0]).toBe("/api/github/recent-files?owner=octocat&repo=notes");
  });

  it("reads a note's history with its limit", async () => {
    const commit = { sha: "abc", message: "Edit", author: null, date: null };
    reply(200, { commits: [commit] });
    await expect(githubBackend.noteHistory(TARGET, "a.md", 30)).resolves.toEqual([commit]);
    const url = new URL(fetchMock.mock.calls[0][0], "https://x.test");
    expect(url.pathname).toBe("/api/github/history");
    expect(url.searchParams.get("limit")).toBe("30");
  });

  it("links a note to its page on GitHub", () => {
    expect(githubBackend.webUrl("octocat", "notes", "main", "a b/c.md")).toMatch(
      /\/octocat\/notes\/blob\/main\/a%20b\/c\.md$/,
    );
  });
});
