import type { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

// The guard sequence is the thing #470 moves out of twenty hand-written
// preambles, so it needs to be pinned harder than any one route was: not just
// that each check happens, but that they happen in the right order and that a
// refusal at any step means the handler never runs.

const auth = vi.hoisted(() => vi.fn());
const getSessionJwt = vi.hoisted(() => vi.fn());
const isSameOriginRequest = vi.hoisted(() => vi.fn());
const enforceRateLimit = vi.hoisted(() => vi.fn());
const resolveRepoAccess = vi.hoisted(() => vi.fn());
const checkRepoAccess = vi.hoisted(() => vi.fn());
const checkBranchWritable = vi.hoisted(() => vi.fn());
const order = vi.hoisted(() => [] as string[]);

vi.mock("@/auth", () => ({ auth }));
vi.mock("@/lib/auth/token", () => ({ getSessionJwt }));
vi.mock("@/lib/security/origin", () => ({
  isSameOriginRequest,
  crossOriginResponse: () => Response.json({ error: "Cross-origin" }, { status: 403 }),
}));
vi.mock("@/lib/security/rate-limit", () => ({
  enforceRateLimit,
  rateLimitResponse: (s: number) =>
    Response.json({ error: "Rate limited" }, { status: 429, headers: { "retry-after": String(s) } }),
}));
vi.mock("@/lib/security/repo-access", () => ({
  resolveRepoAccess,
  checkRepoAccess,
  checkBranchWritable,
}));

const { withWorkspaceRoute } = await import("@/lib/security/route");
type RouteContext<B> = import("@/lib/security/route").RouteContext<B>;

const META = { id: 1, private: true, default_branch: "main" };

function req(
  url = "https://example.test/api/x?owner=octocat&repo=notes",
  init: { method?: string; json?: unknown } = {},
): NextRequest {
  return {
    method: init.method ?? "GET",
    nextUrl: new URL(url),
    json: async () => {
      if (init.json === undefined) throw new SyntaxError("no body");
      return init.json;
    },
  } as unknown as NextRequest;
}

beforeEach(() => {
  vi.clearAllMocks();
  order.length = 0;
  auth.mockImplementation(async () => {
    order.push("session");
    return { user: { name: "octocat" } };
  });
  getSessionJwt.mockImplementation(async () => {
    order.push("jwt");
    return { accessToken: "gho_token", githubId: 7, githubLogin: "octocat" };
  });
  isSameOriginRequest.mockImplementation(() => {
    order.push("origin");
    return true;
  });
  enforceRateLimit.mockImplementation(async () => {
    order.push("rate-limit");
    return { ok: true };
  });
  resolveRepoAccess.mockImplementation(async () => {
    order.push("access");
    return { ok: true, meta: META, mode: "readwrite" };
  });
  checkRepoAccess.mockImplementation(async () => {
    order.push("access");
    return { ok: true, meta: META };
  });
  checkBranchWritable.mockImplementation(() => {
    order.push("branch");
    return null;
  });
});

/** A handler that records that it ran and reports the context it received. */
function handler() {
  return vi.fn((ctx: RouteContext<Record<string, unknown>>) => {
    order.push("handler");
    void ctx;
    return Response.json({ ok: true });
  });
}

describe("the guard order", () => {
  it("refuses cheaply before spending a GitHub round-trip", async () => {
    const run = handler();
    const route = withWorkspaceRoute(
      {
        access: "write",
        target: "body",
        rateLimit: { prefix: "write", limit: 30, windowMs: 60_000 },
      },
      run,
    );

    await route(
      req("https://example.test/api/x", {
        method: "PUT",
        json: { owner: "octocat", repo: "notes", branch: "edits" },
      }),
    );

    expect(order).toEqual([
      "origin",
      "session",
      "jwt",
      "rate-limit",
      "access",
      "branch",
      "handler",
    ]);
  });
});

describe("same-origin", () => {
  it("refuses a cross-origin write before checking the session", async () => {
    isSameOriginRequest.mockReturnValue(false);
    const run = handler();
    const route = withWorkspaceRoute({ access: "write", target: "body" }, run);

    const res = await route(req("https://example.test/api/x", { method: "PUT", json: {} }));

    expect(res.status).toBe(403);
    expect(auth).not.toHaveBeenCalled();
    expect(run).not.toHaveBeenCalled();
  });

  it("does not apply to a GET by default", async () => {
    const route = withWorkspaceRoute({ access: "read", target: "query" }, handler());

    await route(req());

    expect(isSameOriginRequest).not.toHaveBeenCalled();
  });

  it("can be demanded on a GET explicitly", async () => {
    isSameOriginRequest.mockReturnValue(false);
    const route = withWorkspaceRoute(
      { access: "read", target: "query", sameOrigin: true },
      handler(),
    );

    expect((await route(req())).status).toBe(403);
  });
});

describe("session and token", () => {
  it("refuses a signed-out request with 401", async () => {
    auth.mockResolvedValue(null);
    const run = handler();
    const route = withWorkspaceRoute({ access: "read", target: "query" }, run);

    const res = await route(req());

    expect(res.status).toBe(401);
    expect(resolveRepoAccess).not.toHaveBeenCalled();
    expect(run).not.toHaveBeenCalled();
  });

  // A valid session cookie whose GitHub token has gone is the case a bare
  // `auth()` check would wave through.
  it("refuses a session with no GitHub token with 401", async () => {
    getSessionJwt.mockResolvedValue({ githubId: 7 });
    const run = handler();
    const route = withWorkspaceRoute({ access: "read", target: "query" }, run);

    expect((await route(req())).status).toBe(401);
    expect(run).not.toHaveBeenCalled();
  });

  it("refuses when the JWT is missing entirely", async () => {
    getSessionJwt.mockResolvedValue(null);
    const route = withWorkspaceRoute({ access: "read", target: "query" }, handler());

    expect((await route(req())).status).toBe(401);
  });
});

describe("rate limiting", () => {
  it("keys the budget on the GitHub identity, not the session", async () => {
    const route = withWorkspaceRoute(
      {
        access: "read",
        target: "query",
        rateLimit: { prefix: "write", limit: 30, windowMs: 60_000 },
      },
      handler(),
    );

    await route(req());

    expect(enforceRateLimit).toHaveBeenCalledWith("write:7", 30, 60_000);
  });

  it("falls back to the login, then to a constant, when the id is absent", async () => {
    getSessionJwt.mockResolvedValue({ accessToken: "t", githubLogin: "octocat" });
    const route = withWorkspaceRoute(
      {
        access: "read",
        target: "query",
        rateLimit: { prefix: "write", limit: 1, windowMs: 1 },
      },
      handler(),
    );

    await route(req());

    expect(enforceRateLimit).toHaveBeenCalledWith("write:octocat", 1, 1);
  });

  it("answers 429 with the retry delay and never runs the handler", async () => {
    enforceRateLimit.mockResolvedValue({ ok: false, retryAfterSeconds: 42 });
    const run = handler();
    const route = withWorkspaceRoute(
      {
        access: "read",
        target: "query",
        rateLimit: { prefix: "write", limit: 1, windowMs: 1 },
      },
      run,
    );

    const res = await route(req());

    expect(res.status).toBe(429);
    expect(res.headers.get("retry-after")).toBe("42");
    expect(run).not.toHaveBeenCalled();
    expect(resolveRepoAccess).not.toHaveBeenCalled();
  });

  it("skips the budget when none is configured", async () => {
    const route = withWorkspaceRoute({ access: "read", target: "query" }, handler());

    await route(req());

    expect(enforceRateLimit).not.toHaveBeenCalled();
  });
});

describe("repository access", () => {
  it("uses the permissive resolver for a read", async () => {
    const route = withWorkspaceRoute({ access: "read", target: "query" }, handler());

    await route(req());

    expect(resolveRepoAccess).toHaveBeenCalledWith("gho_token", "octocat", "notes");
    expect(checkRepoAccess).not.toHaveBeenCalled();
  });

  // The strict check is what refuses a public read-only viewer, so a write
  // route must never reach for the permissive one.
  it("uses the strict check for a write", async () => {
    const route = withWorkspaceRoute(
      { access: "write", target: "body" },
      handler(),
    );

    await route(
      req("https://example.test/api/x", {
        method: "PUT",
        json: { owner: "octocat", repo: "notes", branch: "edits" },
      }),
    );

    expect(checkRepoAccess).toHaveBeenCalledWith("gho_token", "octocat", "notes");
    expect(resolveRepoAccess).not.toHaveBeenCalled();
  });

  it("returns the allowlist's own refusal untouched", async () => {
    const refusal = Response.json({ error: "Repository not connected." }, { status: 403 });
    resolveRepoAccess.mockResolvedValue({ ok: false, error: refusal });
    const run = handler();
    const route = withWorkspaceRoute({ access: "read", target: "query" }, run);

    const res = await route(req());

    expect(res).toBe(refusal);
    expect(run).not.toHaveBeenCalled();
  });

  it("requires owner and repo", async () => {
    const route = withWorkspaceRoute({ access: "read", target: "query" }, handler());

    const res = await route(req("https://example.test/api/x?owner=octocat"));

    expect(res.status).toBe(400);
    expect(resolveRepoAccess).not.toHaveBeenCalled();
  });

  it("reads the target from the body when told to", async () => {
    const route = withWorkspaceRoute({ access: "write", target: "body" }, handler());

    await route(
      req("https://example.test/api/x", {
        method: "POST",
        json: { owner: "someone", repo: "their-notes", branch: "main" },
      }),
    );

    expect(checkRepoAccess).toHaveBeenCalledWith("gho_token", "someone", "their-notes");
  });

  it("touches no repository at all when access is none", async () => {
    const run = handler();
    const route = withWorkspaceRoute({ access: "none" }, run);

    const res = await route(req("https://example.test/api/link-preview"));

    expect(res.status).toBe(200);
    expect(resolveRepoAccess).not.toHaveBeenCalled();
    expect(checkRepoAccess).not.toHaveBeenCalled();
    expect(run.mock.calls[0][0]).toMatchObject({ owner: "", repo: "", meta: null });
  });
});

describe("branch writability", () => {
  it("checks it for a write", async () => {
    const route = withWorkspaceRoute({ access: "write", target: "body" }, handler());

    await route(
      req("https://example.test/api/x", {
        method: "PUT",
        json: { owner: "octocat", repo: "notes", branch: "main" },
      }),
    );

    expect(checkBranchWritable).toHaveBeenCalledWith(META, "main");
  });

  it("returns the guard's refusal and never runs the handler", async () => {
    const blocked = Response.json({ error: "default branch" }, { status: 403 });
    checkBranchWritable.mockReturnValue(blocked);
    const run = handler();
    const route = withWorkspaceRoute({ access: "write", target: "body" }, run);

    const res = await route(
      req("https://example.test/api/x", {
        method: "PUT",
        json: { owner: "octocat", repo: "notes", branch: "main" },
      }),
    );

    expect(res).toBe(blocked);
    expect(run).not.toHaveBeenCalled();
  });

  it("does not check it for a read", async () => {
    const route = withWorkspaceRoute({ access: "read", target: "query" }, handler());

    await route(req("https://example.test/api/x?owner=o&repo=r&ref=main"));

    expect(checkBranchWritable).not.toHaveBeenCalled();
  });
});

describe("the body", () => {
  it("refuses malformed JSON before any repository work", async () => {
    const run = handler();
    const route = withWorkspaceRoute({ access: "write", target: "body" }, run);

    const res = await route(req("https://example.test/api/x", { method: "PUT" }));

    expect(res.status).toBe(400);
    expect(checkRepoAccess).not.toHaveBeenCalled();
    expect(run).not.toHaveBeenCalled();
  });

  it("hands the parsed body to the handler", async () => {
    const run = handler();
    const route = withWorkspaceRoute<{ owner: string; repo: string; branch: string; note: string }>(
      { access: "write", target: "body" },
      run,
    );

    await route(
      req("https://example.test/api/x", {
        method: "PUT",
        json: { owner: "octocat", repo: "notes", branch: "edits", note: "hello" },
      }),
    );

    expect(run.mock.calls[0][0]).toMatchObject({
      owner: "octocat",
      repo: "notes",
      branch: "edits",
      body: { note: "hello" },
    });
  });
});

describe("error shape", () => {
  it("answers JSON by default", async () => {
    auth.mockResolvedValue(null);
    const route = withWorkspaceRoute({ access: "read", target: "query" }, handler());

    await expect((await route(req())).json()).resolves.toEqual({ error: "Unauthorized" });
  });

  // The asset route streams a binary body; its client reads res.text().
  it("answers plain text when asked", async () => {
    auth.mockResolvedValue(null);
    const route = withWorkspaceRoute(
      { access: "read", target: "query", errors: "text" },
      handler(),
    );

    await expect((await route(req())).text()).resolves.toBe("Unauthorized");
  });
});

// The access check reads the repository from GitHub, which throws for one
// that is missing or out of reach. The hand-written preambles caught that in
// the route's own try/catch; the wrapper has to give the same answer rather
// than let it surface as a 500.
describe("GitHub errors from the access check", () => {
  it("maps a missing repository to 404 and never runs the handler", async () => {
    const { GithubError } = await import("@/lib/github/client");
    resolveRepoAccess.mockRejectedValue(new GithubError(404, "Not Found"));
    const run = handler();
    const route = withWorkspaceRoute({ access: "read", target: "query" }, run);

    const res = await route(req());
    expect(res.status).toBe(404);
    expect(run).not.toHaveBeenCalled();
  });

  it("keeps GitHub's rate limit a 429 in the text shape", async () => {
    const { GithubError } = await import("@/lib/github/client");
    resolveRepoAccess.mockRejectedValue(new GithubError(403, "limit", true, 30));
    const route = withWorkspaceRoute(
      { access: "read", target: "query", errors: "text" },
      handler(),
    );

    const res = await route(req());
    expect(res.status).toBe(429);
    expect(res.headers.get("Retry-After")).toBe("30");
    await expect(res.text()).resolves.toMatch(/rate limit/);
  });
});

describe("body shape", () => {
  it("refuses a JSON body that is not an object", async () => {
    const run = handler();
    const route = withWorkspaceRoute({ access: "write", target: "body" }, run);

    const res = await route(
      req("https://example.test/api/x", { method: "POST", json: null }),
    );
    expect(res.status).toBe(400);
    expect(run).not.toHaveBeenCalled();
  });
});
