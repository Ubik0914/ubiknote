import type { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

// What's left of this route once the guards moved into `withWorkspaceRoute`
// (#470): resolving the ref and building the tree.
//
// The guard sequence itself — signed out, no token, cross-origin, an
// un-allowlisted repo — is covered once in `lib/security/route.test.ts` rather
// than restated per route. That's the point of the wrapper: those assertions
// used to have to be written twenty times to mean anything.

const auth = vi.hoisted(() => vi.fn());
const getSessionJwt = vi.hoisted(() => vi.fn());
const resolveRepoAccess = vi.hoisted(() => vi.fn());
const getTree = vi.hoisted(() => vi.fn());

vi.mock("@/auth", () => ({ auth }));
vi.mock("@/lib/auth/token", () => ({ getSessionJwt }));
vi.mock("@/lib/security/repo-access", () => ({
  resolveRepoAccess,
  checkRepoAccess: vi.fn(),
  checkBranchWritable: vi.fn(() => null),
}));
vi.mock("@/lib/github/tree", () => ({ getTree }));

const { GET } = await import("@/app/api/github/tree/route");

const META = { id: 1, private: true, default_branch: "main" };

function req(query: string): NextRequest {
  return {
    method: "GET",
    nextUrl: new URL(`https://example.test/api/github/tree${query}`),
  } as NextRequest;
}

beforeEach(() => {
  vi.clearAllMocks();
  auth.mockResolvedValue({ user: { name: "octocat" } });
  getSessionJwt.mockResolvedValue({ accessToken: "gho_token", githubId: 7 });
  resolveRepoAccess.mockResolvedValue({ ok: true, meta: META, mode: "readwrite" });
  getTree.mockResolvedValue({
    truncated: false,
    tree: [{ path: "Note.md", mode: "100644", type: "blob", sha: "abc" }],
  });
});

describe("GET /api/github/tree", () => {
  it("returns the built tree for an accessible repo", async () => {
    const res = await GET(req("?owner=octocat&repo=notes&ref=main"));

    expect(res.status).toBe(200);
    await expect(res.json()).resolves.toMatchObject({
      ref: "main",
      truncated: false,
      tree: [expect.objectContaining({ path: "Note.md" })],
    });
    expect(getTree).toHaveBeenCalledWith("gho_token", "octocat", "notes", "main");
  });

  it("passes a non-default ref through", async () => {
    await GET(req("?owner=octocat&repo=notes&ref=feature%2Fx"));

    expect(getTree).toHaveBeenCalledWith("gho_token", "octocat", "notes", "feature/x");
  });

  it("falls back to the repo's default branch when no ref is given", async () => {
    await GET(req("?owner=octocat&repo=notes"));

    expect(getTree).toHaveBeenCalledWith("gho_token", "octocat", "notes", "main");
  });

  it("reports whether GitHub truncated the tree", async () => {
    getTree.mockResolvedValue({ truncated: true, tree: [] });

    await expect((await GET(req("?owner=octocat&repo=notes"))).json()).resolves.toMatchObject({
      truncated: true,
    });
  });

  it("turns a GitHub failure into an error response rather than throwing", async () => {
    getTree.mockRejectedValue(new Error("boom"));

    const res = await GET(req("?owner=octocat&repo=notes"));

    expect(res.status).toBeGreaterThanOrEqual(400);
  });

  // The wrapper owns this, but it's the assertion this route most depends on:
  // the tree must never be fetched for a repo the allowlist refused.
  it("never fetches the tree when access is refused", async () => {
    resolveRepoAccess.mockResolvedValue({
      ok: false,
      error: Response.json({ error: "Repository not connected." }, { status: 403 }),
    });

    const res = await GET(req("?owner=octocat&repo=secret"));

    expect(res.status).toBe(403);
    expect(getTree).not.toHaveBeenCalled();
  });
});
