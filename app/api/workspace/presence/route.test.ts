import type { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

// What the presence route adds on top of `withWorkspaceRoute`: who may take
// part, where the login comes from, and leaving. The guard sequence itself is
// covered in lib/security/route.test.ts.

const auth = vi.hoisted(() => vi.fn());
const getSessionJwt = vi.hoisted(() => vi.fn());
const resolveRepoAccess = vi.hoisted(() => vi.fn());

vi.mock("@/auth", () => ({ auth }));
vi.mock("@/lib/auth/token", () => ({ getSessionJwt }));
vi.mock("@/lib/security/repo-access", () => ({
  resolveRepoAccess,
  checkRepoAccess: vi.fn(),
  checkBranchWritable: vi.fn(() => null),
}));

const { POST } = await import("@/app/api/workspace/presence/route");
const { resetPresenceMemory } = await import("@/lib/workspace/presence-store");

const META = { id: 1, private: true, default_branch: "main", full_name: "o/r" };
const SHA = "d".repeat(40);

function req(body: unknown): NextRequest {
  return {
    method: "POST",
    headers: new Headers({ "sec-fetch-site": "same-origin" }),
    nextUrl: new URL("https://example.test/api/workspace/presence"),
    json: async () => body,
  } as unknown as NextRequest;
}

function report(client: string, extra: Record<string, unknown> = {}) {
  return { owner: "o", repo: "r", client, path: "a.md", state: "editing", sha: SHA, ...extra };
}

function as(login: string, mode: "readwrite" | "readonly" = "readwrite") {
  getSessionJwt.mockResolvedValue({ accessToken: "gho_token", githubId: login.length, githubLogin: login });
  resolveRepoAccess.mockResolvedValue({ ok: true, meta: META, mode });
}

beforeEach(() => {
  vi.clearAllMocks();
  resetPresenceMemory();
  vi.stubEnv("UPSTASH_REDIS_REST_URL", "");
  vi.stubEnv("UPSTASH_REDIS_REST_TOKEN", "");
  auth.mockResolvedValue({ user: { name: "x" } });
});

describe("POST /api/workspace/presence", () => {
  it("shows each writer the other, never themselves", async () => {
    as("alice");
    await POST(req(report("client-alice1")));
    as("bob");
    const res = await POST(req(report("client-bob001")));
    const { others } = (await res.json()) as { others: Array<{ login: string }> };
    expect(others.map((e) => e.login)).toEqual(["alice"]);
  });

  it("takes the login from the session, not the body", async () => {
    as("mallory");
    await POST(req(report("client-mall01", { login: "alice" })));
    as("bob");
    const res = await POST(req(report("client-bob001")));
    const { others } = (await res.json()) as { others: Array<{ login: string }> };
    expect(others.map((e) => e.login)).toEqual(["mallory"]);
  });

  it("neither records nor answers a read-only viewer", async () => {
    as("alice");
    await POST(req(report("client-alice1")));
    as("reader", "readonly");
    const res = await POST(req(report("client-read01")));
    expect(await res.json()).toEqual({ others: [] });
    as("bob");
    const res2 = await POST(req(report("client-bob001")));
    const { others } = (await res2.json()) as { others: Array<{ login: string }> };
    expect(others.map((e) => e.login)).toEqual(["alice"]);
  });

  it("forgets a tab that leaves", async () => {
    as("alice");
    await POST(req(report("client-alice1")));
    await POST(req(report("client-alice1", { leave: true })));
    as("bob");
    const res = await POST(req(report("client-bob001")));
    expect(((await res.json()) as { others: unknown[] }).others).toEqual([]);
  });

  it("refuses a malformed report", async () => {
    as("alice");
    const res = await POST(req(report("x", { state: "typing" })));
    expect(res.status).toBe(400);
  });
});
