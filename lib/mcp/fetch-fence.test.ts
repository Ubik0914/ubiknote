import { createServer, type Server } from "node:http";

import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

// Everything about the fetch is real here — lib/net/fetch-page.ts is NOT
// mocked. Only the GitHub half is, because a connected workspace is a
// precondition of the tool rather than the thing under test.
//
// What this file is for: lib/mcp/tools.test.ts stubs the fence and so can only
// show that the tool believes what the fence tells it. This one stands up an
// actual server on loopback and checks that the tool cannot reach it — the
// property that matters, exercised end to end through the code that ships.
vi.mock("@/lib/security/repo-access", () => ({
  checkRepoConnected: async () => ({
    ok: true,
    meta: { id: 7, full_name: "me/notes", default_branch: "main" },
  }),
  checkBranchWritable: () => null,
}));
vi.mock("@/lib/security/rate-limit", () => ({
  enforceRateLimit: async () => ({ ok: true, retryAfterSeconds: 0 }),
}));

import { executeMcpTool } from "@/lib/mcp/tools";
import type { AccessGrant } from "@/lib/oauth/tokens";

const CTX = {
  grant: {
    sub: "42",
    login: "someone",
    gh: "gh-token",
    workspace: "me/notes",
    workspaceId: 7,
  } as AccessGrant,
  ip: null,
  userAgent: null,
};

let server: Server;
let port = 0;
let hits = 0;

beforeAll(async () => {
  server = createServer((_req, res) => {
    hits += 1;
    res.writeHead(200, { "content-type": "text/html" });
    res.end("<!doctype html><html><body><article><p>internal service</p></article></body></html>");
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  port = typeof address === "object" && address ? address.port : 0;
});

afterAll(() => {
  server.close();
});

beforeEach(() => {
  hits = 0;
  vi.spyOn(console, "log").mockImplementation(() => {});
});

describe("what fetch_page can reach", () => {
  it("cannot read a service on loopback, and never connects to it", async () => {
    const result = await executeMcpTool("fetch_page", { url: `http://127.0.0.1:${port}/` }, CTX);
    expect(result.ok).toBe(false);
    expect(result.text).toContain("public http(s) page");
    // The point is not the error message — it is that nothing was contacted.
    expect(hits).toBe(0);
  });

  it("cannot read it through localhost either", async () => {
    const result = await executeMcpTool("fetch_page", { url: `http://localhost:${port}/` }, CTX);
    expect(result.ok).toBe(false);
    expect(hits).toBe(0);
  });

  it.each([
    ["the cloud metadata endpoint", "http://169.254.169.254/latest/meta-data/"],
    ["a private network address", "http://10.0.0.5/admin"],
    ["another private range", "http://192.168.1.1/"],
    ["a non-http scheme", "file:///etc/passwd"],
    ["a scheme with no host at all", "data:text/html,<p>hi"],
  ])("refuses %s", async (_label, url) => {
    const result = await executeMcpTool("fetch_page", { url }, CTX);
    expect(result.ok).toBe(false);
  });
});
