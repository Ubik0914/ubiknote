import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// Everything outside this tool is stubbed: the workspace is GitHub, the fence
// is the network, and both are somebody else's tests. What is under test is
// what the tool decides — what the bytes are, where they go, what is refused.
const checkRepoConnected = vi.fn();
const fetchPublicImage = vi.fn();
const enforceRateLimit = vi.fn();
const getTree = vi.fn();
const getFileContent = vi.fn();
const getFileSha = vi.fn();
const getFileWithSha = vi.fn();
const putBinaryFile = vi.fn();
const commitBatch = vi.fn();

vi.mock("@/lib/security/repo-access", () => ({
  checkRepoConnected: (...args: unknown[]) => checkRepoConnected(...args),
  checkBranchWritable: () => null,
}));
vi.mock("@/lib/net/fetch-page", () => ({
  fetchPublicHtml: vi.fn(),
  fetchPublicImage: (...args: unknown[]) => fetchPublicImage(...args),
}));
vi.mock("@/lib/security/rate-limit", () => ({
  enforceRateLimit: (...args: unknown[]) => enforceRateLimit(...args),
}));
vi.mock("@/lib/github/tree", () => ({
  getTree: (...args: unknown[]) => getTree(...args),
}));
vi.mock("@/lib/github/file", () => ({
  getFileContent: (...args: unknown[]) => getFileContent(...args),
  getFileSha: (...args: unknown[]) => getFileSha(...args),
  getFileWithSha: (...args: unknown[]) => getFileWithSha(...args),
  putBinaryFile: (...args: unknown[]) => putBinaryFile(...args),
}));
vi.mock("@/lib/github/batch", () => ({
  commitBatch: (...args: unknown[]) => commitBatch(...args),
  BatchConflictError: class extends Error {},
  BatchStaleError: class extends Error {},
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

/** A real PNG header, padded — enough for the sniffer to be sure. */
const PNG = new Uint8Array(64);
PNG.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], 0);

const SVG = new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg"></svg>');

type LogSpy = { mock: { calls: unknown[][] } };

function auditLines(spy: LogSpy): Array<Record<string, unknown>> {
  return spy.mock.calls
    .map((call) => String(call[0]))
    .filter((line) => line.includes("vaulter_audit"))
    .map((line) => JSON.parse(line) as Record<string, unknown>);
}

/** The path putBinaryFile was called with, or null when it was not. */
function written(): string | null {
  const call = putBinaryFile.mock.calls[0];
  return call ? (call[3] as string) : null;
}

let log: LogSpy;

beforeEach(() => {
  checkRepoConnected.mockResolvedValue({
    ok: true,
    meta: { id: 7, full_name: "me/notes", default_branch: "main" },
  });
  enforceRateLimit.mockResolvedValue({ ok: true, retryAfterSeconds: 0 });
  fetchPublicImage.mockResolvedValue({
    ok: true,
    url: "https://example.com/img/cover.png",
    contentType: "image/png",
    bytes: PNG,
  });
  getTree.mockResolvedValue({ tree: [{ path: "Notes/note.md", type: "blob" }] });
  // No settings.json in the workspace unless a test writes one.
  getFileContent.mockRejectedValue(new Error("404"));
  getFileSha.mockResolvedValue(null);
  getFileWithSha.mockResolvedValue({ content: "# Plan\n\nbody", sha: "sha-1" });
  putBinaryFile.mockResolvedValue({ commitSha: "commit-1", githubRequestId: "req-1" });
  commitBatch.mockResolvedValue({ committed: true, commitSha: "commit-2" });
  log = vi.spyOn(console, "log").mockImplementation(() => {}) as unknown as LogSpy;
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.clearAllMocks();
});

describe("save_image", () => {
  it("is offered, and asks for nothing in particular", () => {
    const tool = MCP_TOOLS.find((t) => t.name === "save_image");
    expect(tool).toBeTruthy();
    // Either source will do, so neither can be required.
    expect(tool?.inputSchema.required).toBeUndefined();
  });

  it("saves a fetched image under the name the address gave it", async () => {
    const result = await executeMcpTool(
      "save_image",
      { url: "https://example.com/img/cover.png" },
      CTX,
    );
    expect(result.ok).toBe(true);
    expect(written()).toBe("cover.png");
    expect(result.text).toContain("![[cover.png]]");
    // The bytes go out Base64-encoded, which is the Contents API's own format.
    expect(putBinaryFile.mock.calls[0][4]).toBe(Buffer.from(PNG).toString("base64"));
  });

  it("puts it in the workspace's attachment folder when it has one", async () => {
    getFileContent.mockResolvedValue(JSON.stringify({ attachmentFolder: "assets" }));
    await executeMcpTool("save_image", { url: "https://example.com/img/cover.png" }, CTX);
    expect(written()).toBe("assets/cover.png");
  });

  it("falls back to the folder of the note it is being embedded into", async () => {
    await executeMcpTool(
      "save_image",
      { url: "https://example.com/img/cover.png", embed_in: "Notes/note.md" },
      CTX,
    );
    expect(written()).toBe("Notes/cover.png");
  });

  it("gives it a free name rather than replacing what is there", async () => {
    getTree.mockResolvedValue({ tree: [{ path: "cover.png", type: "blob" }] });
    const result = await executeMcpTool(
      "save_image",
      { url: "https://example.com/img/cover.png" },
      CTX,
    );
    expect(written()).toBe("cover 1.png");
    expect(result.text).toContain("![[cover 1.png]]");
  });

  it("takes bytes directly, data: prefix and all", async () => {
    const result = await executeMcpTool(
      "save_image",
      {
        content_base64: `data:image/png;base64,${Buffer.from(PNG).toString("base64")}`,
        path: "assets/diagram.png",
      },
      CTX,
    );
    expect(result.ok).toBe(true);
    expect(written()).toBe("assets/diagram.png");
    expect(fetchPublicImage).not.toHaveBeenCalled();
  });

  it("refuses bytes that are not one of the raster formats", async () => {
    fetchPublicImage.mockResolvedValue({
      ok: true,
      url: "https://example.com/logo.png",
      // An SVG served as a PNG: the header is the only thing that can tell.
      contentType: "image/png",
      bytes: SVG,
    });
    const result = await executeMcpTool(
      "save_image",
      { url: "https://example.com/logo.png" },
      CTX,
    );
    expect(result.ok).toBe(false);
    expect(result.text).toContain("SVG");
    expect(putBinaryFile).not.toHaveBeenCalled();
  });

  it("refuses a path that names a different format than the bytes are", async () => {
    const result = await executeMcpTool(
      "save_image",
      {
        content_base64: Buffer.from(PNG).toString("base64"),
        path: "assets/cover.jpg",
      },
      CTX,
    );
    expect(result.ok).toBe(false);
    expect(result.text).toContain("PNG");
    expect(putBinaryFile).not.toHaveBeenCalled();
  });

  it("accepts .jpeg for a JPEG named .jpg and the other way round", async () => {
    const jpeg = new Uint8Array(64);
    jpeg.set([0xff, 0xd8, 0xff, 0xe0], 0);
    const result = await executeMcpTool(
      "save_image",
      { content_base64: Buffer.from(jpeg).toString("base64"), path: "a/photo.jpeg" },
      CTX,
    );
    expect(result.ok).toBe(true);
    expect(written()).toBe("a/photo.jpeg");
  });

  it("refuses a protected path and a path that is not an image", async () => {
    const config = await executeMcpTool(
      "save_image",
      {
        content_base64: Buffer.from(PNG).toString("base64"),
        path: ".workspace-md/settings.png",
      },
      CTX,
    );
    expect(config.ok).toBe(false);
    expect(config.text).toContain("protected");

    const note = await executeMcpTool(
      "save_image",
      { content_base64: Buffer.from(PNG).toString("base64"), path: "Notes/note.md" },
      CTX,
    );
    expect(note.ok).toBe(false);
    expect(putBinaryFile).not.toHaveBeenCalled();
  });

  it("will not overwrite a file at a path it was given", async () => {
    getFileSha.mockResolvedValue("existing-sha");
    const result = await executeMcpTool(
      "save_image",
      { content_base64: Buffer.from(PNG).toString("base64"), path: "assets/cover.png" },
      CTX,
    );
    expect(result.ok).toBe(false);
    expect(result.text).toContain("already exists");
    expect(putBinaryFile).not.toHaveBeenCalled();
  });

  it("wants exactly one source", async () => {
    const neither = await executeMcpTool("save_image", {}, CTX);
    expect(neither.ok).toBe(false);
    const both = await executeMcpTool(
      "save_image",
      { url: "https://example.com/a.png", content_base64: "AAAA" },
      CTX,
    );
    expect(both.ok).toBe(false);
    expect(fetchPublicImage).not.toHaveBeenCalled();
  });

  it("appends the embed to the note when asked, after the image is committed", async () => {
    const result = await executeMcpTool(
      "save_image",
      { url: "https://example.com/img/cover.png", embed_in: "Notes/note.md" },
      CTX,
    );
    expect(result.ok).toBe(true);
    const ops = commitBatch.mock.calls[0][5] as Array<{ path: string; content: string }>;
    expect(ops[0].path).toBe("Notes/note.md");
    expect(ops[0].content).toBe("# Plan\n\nbody\n\n![[cover.png]]");
  });

  it("says the image was saved even when the embed could not be added", async () => {
    commitBatch.mockRejectedValue(new Error("note is gone"));
    const result = await executeMcpTool(
      "save_image",
      { url: "https://example.com/img/cover.png", embed_in: "Notes/note.md" },
      CTX,
    );
    expect(result.ok).toBe(false);
    expect(result.text).toContain("Saved Notes/cover.png");
    expect(result.text).toContain("note is gone");
  });

  it("refuses what the fence turned away, and records the attempt", async () => {
    fetchPublicImage.mockResolvedValue({ ok: false, reason: "unsupported-url" });
    const result = await executeMcpTool(
      "save_image",
      { url: "http://169.254.169.254/latest.png" },
      CTX,
    );
    expect(result.ok).toBe(false);
    expect(putBinaryFile).not.toHaveBeenCalled();
    expect(auditLines(log)).toContainEqual(
      expect.objectContaining({
        op: "fetch-image",
        url: "http://169.254.169.254/latest.png",
        outcome: "unsupported-url",
      }),
    );
  });

  it("refuses an image over the size limit", async () => {
    fetchPublicImage.mockResolvedValue({ ok: false, reason: "too-large" });
    const result = await executeMcpTool("save_image", { url: "https://example.com/big.png" }, CTX);
    expect(result.ok).toBe(false);
    expect(result.text).toContain("10 MiB");
    expect(auditLines(log)).toContainEqual(
      expect.objectContaining({ op: "fetch-image", outcome: "too-large" }),
    );
  });

  it("audits the fetch and the commit, both naming the workspace", async () => {
    await executeMcpTool("save_image", { url: "https://example.com/img/cover.png" }, CTX);
    const lines = auditLines(log);
    expect(lines).toContainEqual(
      expect.objectContaining({ op: "fetch-image", outcome: "ok", repo_full_name: "me/notes" }),
    );
    expect(lines).toContainEqual(
      expect.objectContaining({
        op: "put",
        path: "cover.png",
        commit_sha: "commit-1",
        repo_full_name: "me/notes",
      }),
    );
  });

  it("stops when the fetch budget is spent", async () => {
    enforceRateLimit.mockResolvedValue({ ok: false, retryAfterSeconds: 30 });
    const result = await executeMcpTool(
      "save_image",
      { url: "https://example.com/img/cover.png" },
      CTX,
    );
    expect(result.ok).toBe(false);
    expect(result.text).toContain("30s");
    expect(fetchPublicImage).not.toHaveBeenCalled();
  });
});
