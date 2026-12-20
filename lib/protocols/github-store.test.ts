import { beforeEach, describe, expect, it, vi } from "vitest";

const commitBatch = vi.fn();
const githubJson = vi.fn();
const readManyFiles = vi.fn();
const getFileSha = vi.fn();

vi.mock("server-only", () => ({}));
vi.mock("@/lib/github/batch", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/github/batch")>();
  return { ...actual, commitBatch: (...a: unknown[]) => commitBatch(...a) };
});
vi.mock("@/lib/github/client", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/github/client")>();
  return { ...actual, githubJson: (...a: unknown[]) => githubJson(...a) };
});
vi.mock("@/lib/github/bulk-read", () => ({ readManyFiles: (...a: unknown[]) => readManyFiles(...a) }));
vi.mock("@/lib/github/file", () => ({ getFileSha: (...a: unknown[]) => getFileSha(...a) }));
vi.mock("@/lib/github/history", () => ({ recentCommitsForPath: async () => [] }));

import { BatchStaleError } from "@/lib/github/batch";
import { GithubError } from "@/lib/github/client";
import { githubProtocolStore } from "./github-store";
import { ProtocolError } from "./service";

const store = () => githubProtocolStore("t", "me", "notes", "main");
const PATH = ".workspace-md/protocols/a.md";

beforeEach(() => {
  commitBatch.mockReset().mockResolvedValue({ committed: true, commitSha: "c1" });
  githubJson.mockReset();
  readManyFiles.mockReset();
  getFileSha.mockReset();
});

describe("githubProtocolStore", () => {
  it("lists the protocol files with their blob SHAs, and nothing when the folder is missing", async () => {
    githubJson.mockResolvedValueOnce([
      { type: "file", name: "a.md", path: PATH },
      { type: "dir", name: "x", path: ".workspace-md/protocols/x" },
      { type: "file", name: "notes.txt", path: ".workspace-md/protocols/notes.txt" },
    ]);
    readManyFiles.mockResolvedValueOnce(new Map([[PATH, { content: "body", sha: "s1" }]]));
    expect(await store().list()).toEqual([{ path: PATH, content: "body", rev: "s1" }]);

    githubJson.mockRejectedValueOnce(new GithubError(404, "Not Found"));
    expect(await store().list()).toEqual([]);
  });

  it("creates with ifAbsent and updates under the SHA it read", async () => {
    await store().write(PATH, "x", null, "create");
    expect(commitBatch.mock.calls[0][5]).toEqual([{ kind: "put", path: PATH, content: "x", ifAbsent: true }]);
    await store().write(PATH, "y", "s1", "update");
    expect(commitBatch.mock.calls[1][5]).toEqual([{ kind: "put", path: PATH, content: "y", expectedSha: "s1" }]);
  });

  it("turns GitHub's stale answer into a stale protocol error", async () => {
    commitBatch.mockRejectedValueOnce(new BatchStaleError([PATH], { [PATH]: "s2" }));
    await expect(store().write(PATH, "y", "s1", "update")).rejects.toBeInstanceOf(ProtocolError);
  });

  it("deletes only the version it read", async () => {
    getFileSha.mockResolvedValueOnce("s2");
    await expect(store().remove(PATH, "s1", "delete")).rejects.toMatchObject({ code: "stale" });
    expect(commitBatch).not.toHaveBeenCalled();
    getFileSha.mockResolvedValueOnce("s1");
    await store().remove(PATH, "s1", "delete");
    expect(commitBatch.mock.calls[0][5]).toEqual([{ kind: "delete", path: PATH }]);
  });
});
