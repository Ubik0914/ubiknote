import { beforeEach, describe, expect, it, vi } from "vitest";

// Mock the GitHub data layer resolveRepoAccess depends on. getRepo → repo
// metadata, githubJson → the installation allowlist, getFileContent → the
// workspace's committed settings.json (for the publicReadonly opt-in).
vi.mock("@/lib/github/tree", () => ({ getRepo: vi.fn() }));
vi.mock("@/lib/github/file", () => ({ getFileContent: vi.fn() }));
vi.mock("@/lib/github/client", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/github/client")>();
  return { ...actual, githubJson: vi.fn() };
});

import { getFileContent } from "@/lib/github/file";
import { getRepo } from "@/lib/github/tree";
import { githubJson } from "@/lib/github/client";

import { checkRepoAccess, checkRepoConnected, resolveRepoAccess } from "./repo-access";

const getRepoMock = vi.mocked(getRepo);
const githubJsonMock = vi.mocked(githubJson);
const getFileContentMock = vi.mocked(getFileContent);

// Unique token per test → sidesteps the module-level per-token caches.
let tokenSeq = 0;
const freshToken = () => `tok-${++tokenSeq}`;

function meta(
  overrides: Partial<{ id: number; private: boolean; permissions: { push: boolean } }> = {},
) {
  return {
    id: overrides.id ?? 100,
    private: overrides.private ?? false,
    default_branch: "main",
    full_name: "owner/repo",
    permissions: overrides.permissions,
  } as never;
}

// githubJson serves the two allowlist endpoints; `ids` are the installed repos.
function mockAllowlist(ids: number[]) {
  githubJsonMock.mockImplementation((_token: string, url: string) => {
    if (url.startsWith("/user/installations?")) {
      return Promise.resolve({ installations: [{ id: 1 }] }) as never;
    }
    return Promise.resolve({
      total_count: ids.length,
      repositories: ids.map((id) => ({ id })),
    }) as never;
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  getFileContentMock.mockResolvedValue(JSON.stringify({ publicReadonly: false }));
});

describe("resolveRepoAccess", () => {
  it("grants read-write for a repo in the installation allowlist", async () => {
    getRepoMock.mockResolvedValue(meta({ id: 100, private: true }));
    mockAllowlist([100]);
    const r = await resolveRepoAccess(freshToken(), "owner", "repo");
    expect(r.ok).toBe(true);
    expect(r.ok && r.mode).toBe("readwrite");
  });

  it("is read-only for an installed repo the person may not push to", async () => {
    getRepoMock.mockResolvedValue(meta({ id: 100, private: true, permissions: { push: false } }));
    mockAllowlist([100]);
    const r = await resolveRepoAccess(freshToken(), "owner", "repo");
    expect(r.ok && r.mode).toBe("readonly");
    const write = await checkRepoAccess(freshToken(), "owner", "repo");
    expect(!write.ok && write.error.status).toBe(403);
    // The MCP server still opens it, to read.
    expect((await checkRepoConnected(freshToken(), "owner", "repo")).ok).toBe(true);
  });

  it("grants read-write when GitHub says the person may push", async () => {
    getRepoMock.mockResolvedValue(meta({ id: 100, private: true, permissions: { push: true } }));
    mockAllowlist([100]);
    expect((await checkRepoAccess(freshToken(), "owner", "repo")).ok).toBe(true);
  });

  it("does not count an opted-in public repo as connected", async () => {
    getRepoMock.mockResolvedValue(meta({ id: 200, private: false }));
    mockAllowlist([]);
    getFileContentMock.mockResolvedValue(JSON.stringify({ publicReadonly: true }));
    expect((await checkRepoConnected(freshToken(), "owner", "repo")).ok).toBe(false);
  });

  it("grants read-only for a public repo that opted in via publicReadonly", async () => {
    getRepoMock.mockResolvedValue(meta({ id: 200, private: false }));
    mockAllowlist([]); // not installed
    getFileContentMock.mockResolvedValue(JSON.stringify({ publicReadonly: true }));
    const r = await resolveRepoAccess(freshToken(), "owner", "repo");
    expect(r.ok).toBe(true);
    expect(r.ok && r.mode).toBe("readonly");
  });

  it("denies a public repo that did not opt in", async () => {
    getRepoMock.mockResolvedValue(meta({ id: 300, private: false }));
    mockAllowlist([]);
    getFileContentMock.mockResolvedValue(JSON.stringify({ publicReadonly: false }));
    const r = await resolveRepoAccess(freshToken(), "owner", "repo");
    expect(r.ok).toBe(false);
    expect(r.ok === false && r.error.status).toBe(403);
  });

  it("never grants read-only for a private, non-installed repo (even if opted in)", async () => {
    getRepoMock.mockResolvedValue(meta({ id: 400, private: true }));
    mockAllowlist([]);
    // A private repo that somehow carries the flag must still be denied.
    getFileContentMock.mockResolvedValue(JSON.stringify({ publicReadonly: true }));
    const r = await resolveRepoAccess(freshToken(), "owner", "repo");
    expect(r.ok).toBe(false);
    expect(r.ok === false && r.error.status).toBe(403);
    // The opt-in file is not even consulted for a private repo.
    expect(getFileContentMock).not.toHaveBeenCalled();
  });

  it("treats a missing settings.json as not opted in", async () => {
    getRepoMock.mockResolvedValue(meta({ id: 500, private: false }));
    mockAllowlist([]);
    getFileContentMock.mockRejectedValue(new Error("404 Not Found"));
    const r = await resolveRepoAccess(freshToken(), "owner", "repo");
    expect(r.ok).toBe(false);
  });
});
