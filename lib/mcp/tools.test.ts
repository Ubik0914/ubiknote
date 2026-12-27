import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// The workspace half is GitHub; only the page-fetching tool is under test here,
// so the repo check is stubbed to a connected workspace and the fence and the
// limiter are stubbed so each case can choose what they say.
const checkRepoConnected = vi.fn();
const fetchPublicHtml = vi.fn();
const enforceRateLimit = vi.fn();

vi.mock("@/lib/security/repo-access", () => ({
  checkRepoConnected: (...args: unknown[]) => checkRepoConnected(...args),
  checkBranchWritable: () => null,
}));
vi.mock("@/lib/net/fetch-page", () => ({
  fetchPublicHtml: (...args: unknown[]) => fetchPublicHtml(...args),
}));
vi.mock("@/lib/security/rate-limit", () => ({
  enforceRateLimit: (...args: unknown[]) => enforceRateLimit(...args),
}));

import { executeMcpTool, MCP_TOOLS } from "@/lib/mcp/tools";
import type { AccessGrant } from "@/lib/oauth/tokens";

const CTX = {
  grant: {
    sub: "42",
    login: "someone",
    gh: "gh-token",
    workspace: "me/notes",
    workspaceId: 7,
  } as AccessGrant,
  ip: "203.0.113.9",
  userAgent: "test-client",
};

const PAGE = `<!doctype html><html><head><title>Ship it</title></head><body>
  <nav><a href="/x">nav</a></nav>
  <article><h1>Ship it</h1><p>${"A sentence that is long enough to win on link density. ".repeat(8)}</p></article>
</body></html>`;

type LogSpy = { mock: { calls: unknown[][] } };

/** The audit lines this call emitted. */
function auditLines(spy: LogSpy): Array<Record<string, unknown>> {
  return spy.mock.calls
    .map((call) => String(call[0]))
    .filter((line) => line.includes("vaulter_audit"))
    .map((line) => JSON.parse(line) as Record<string, unknown>);
}

let log: LogSpy;

beforeEach(() => {
  checkRepoConnected.mockResolvedValue({
    ok: true,
    meta: { id: 7, full_name: "me/notes", default_branch: "main" },
  });
  enforceRateLimit.mockResolvedValue({ ok: true, retryAfterSeconds: 0 });
  fetchPublicHtml.mockResolvedValue({ ok: true, url: "https://example.com/post", html: PAGE });
  log = vi.spyOn(console, "log").mockImplementation(() => {});
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.clearAllMocks();
});

describe("fetch_page", () => {
  it("is advertised to the client", () => {
    const tool = MCP_TOOLS.find((t) => t.name === "fetch_page");
    expect(tool?.inputSchema.required).toEqual(["url"]);
  });

  it("returns the page as a note: heading, source line, then the article", async () => {
    const result = await executeMcpTool("fetch_page", { url: "https://example.com/post" }, CTX);
    expect(result.ok).toBe(true);
    expect(result.text.startsWith("## Ship it\n\n> 出典: <https://example.com/post>")).toBe(true);
    expect(result.text).toContain("link density");
    // Chrome the extractor is supposed to drop.
    expect(result.text).not.toContain("nav");
  });

  it("reads the address the redirect chain ended on, not the one asked for", async () => {
    // The source line has to point at the page that was actually read, or the
    // note records a URL whose content nobody fetched.
    fetchPublicHtml.mockResolvedValue({ ok: true, url: "https://example.com/final", html: PAGE });
    const result = await executeMcpTool("fetch_page", { url: "https://example.com/start" }, CTX);
    expect(result.text).toContain("出典: <https://example.com/final>");
  });

  it("never fetches when the workspace is no longer connected", async () => {
    // The grant's whole reason to exist is that workspace. Losing it must take
    // the outbound reach with it, not leave a bare fetcher behind.
    checkRepoConnected.mockResolvedValue({ ok: false });
    const result = await executeMcpTool("fetch_page", { url: "https://example.com/post" }, CTX);
    expect(result.ok).toBe(false);
    expect(fetchPublicHtml).not.toHaveBeenCalled();
  });

  it("refuses what the fence turns away, and says so without guessing why", async () => {
    fetchPublicHtml.mockResolvedValue({ ok: false, reason: "unsupported-url" });
    const result = await executeMcpTool("fetch_page", { url: "http://169.254.169.254/latest" }, CTX);
    expect(result.ok).toBe(false);
    expect(result.text).toContain("public http(s) page");
  });

  it("audits the refusals too — a probe for an open door is what they look like", async () => {
    fetchPublicHtml.mockResolvedValue({ ok: false, reason: "unsupported-url" });
    await executeMcpTool("fetch_page", { url: "http://169.254.169.254/latest" }, CTX);
    const [entry] = auditLines(log);
    expect(entry).toMatchObject({
      op: "fetch-page",
      outcome: "unsupported-url",
      url: "http://169.254.169.254/latest",
      repo_full_name: "me/notes",
      user_login: "someone",
    });
  });

  it("audits a success without recording anything the page said", async () => {
    await executeMcpTool("fetch_page", { url: "https://example.com/post" }, CTX);
    const [entry] = auditLines(log);
    expect(entry).toMatchObject({ op: "fetch-page", outcome: "ok" });
    expect(JSON.stringify(entry)).not.toContain("link density");
    expect(JSON.stringify(entry)).not.toContain("gh-token");
  });

  it("stops at the rate limit instead of fetching", async () => {
    enforceRateLimit.mockResolvedValue({ ok: false, retryAfterSeconds: 31 });
    const result = await executeMcpTool("fetch_page", { url: "https://example.com/post" }, CTX);
    expect(result.ok).toBe(false);
    expect(result.text).toContain("31s");
    expect(fetchPublicHtml).not.toHaveBeenCalled();
  });

  it("reports a page with no article rather than writing an empty note", async () => {
    fetchPublicHtml.mockResolvedValue({
      ok: true,
      url: "https://example.com/gallery",
      html: "<!doctype html><html><body><nav>a</nav></body></html>",
    });
    const result = await executeMcpTool("fetch_page", { url: "https://example.com/gallery" }, CTX);
    expect(result.ok).toBe(false);
    expect(auditLines(log)[0]).toMatchObject({ outcome: "no-article" });
  });

  it("rejects a missing url before doing anything at all", async () => {
    for (const input of [{}, { url: "" }, { url: 7 }]) {
      const result = await executeMcpTool("fetch_page", input, CTX);
      expect(result.ok).toBe(false);
    }
    expect(checkRepoConnected).not.toHaveBeenCalled();
    expect(fetchPublicHtml).not.toHaveBeenCalled();
  });
});
