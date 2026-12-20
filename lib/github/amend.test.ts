import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("./client", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./client")>();
  return { ...actual, githubJson: vi.fn() };
});
vi.mock("./file", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./file")>();
  return { ...actual, putFileContent: vi.fn() };
});

import { githubJson } from "./client";
import { putFileContent } from "./file";

import { amendOrAppendFile } from "./amend";

const githubJsonMock = vi.mocked(githubJson);
const putFileContentMock = vi.mocked(putFileContent);

const OWNER = "octocat";
const REPO = "notes";
const BRANCH = "main";
const PATH = "Inbox/note.md";

beforeEach(() => {
  vi.clearAllMocks();
  putFileContentMock.mockResolvedValue({
    commitSha: "fallback-commit",
    contentSha: "fallback-blob",
    githubRequestId: "req-fallback",
  });
});

describe("amendOrAppendFile", () => {
  it("falls back to a normal commit when parentCommitSha is null", async () => {
    const result = await amendOrAppendFile(
      "tok",
      OWNER,
      REPO,
      BRANCH,
      PATH,
      "content",
      "Update note",
      null,
      "old-blob-sha",
    );
    expect(result.amended).toBe(false);
    expect(result.commitSha).toBe("fallback-commit");
    expect(putFileContentMock).toHaveBeenCalledWith(
      "tok",
      OWNER,
      REPO,
      PATH,
      "content",
      "Update note",
      BRANCH,
      "old-blob-sha",
    );
    expect(githubJsonMock).not.toHaveBeenCalled();
  });

  it("amends in place when the branch is still exactly where our last save left it", async () => {
    githubJsonMock.mockImplementation(((token: string, path: string) => {
      if (path.endsWith("/git/ref/heads/main")) {
        return Promise.resolve({ object: { sha: "commit-A" } });
      }
      if (path.endsWith("/git/commits/commit-A")) {
        return Promise.resolve({
          tree: { sha: "tree-base" },
          parents: [{ sha: "commit-0" }],
        });
      }
      if (path.endsWith("/git/blobs")) {
        return Promise.resolve({ sha: "blob-new" });
      }
      if (path.endsWith("/git/trees")) {
        return Promise.resolve({ sha: "tree-new" });
      }
      if (path.endsWith("/git/commits")) {
        return Promise.resolve({ sha: "commit-B" });
      }
      if (path.endsWith("/git/refs/heads/main")) {
        return Promise.resolve({});
      }
      throw new Error(`unexpected path ${path}`);
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
    }) as any);

    const result = await amendOrAppendFile(
      "tok",
      OWNER,
      REPO,
      BRANCH,
      PATH,
      "new content",
      "Update note",
      "commit-A",
      "old-blob-sha",
    );

    expect(result.amended).toBe(true);
    expect(result.commitSha).toBe("commit-B");
    expect(result.contentSha).toBe("blob-new");
    expect(putFileContentMock).not.toHaveBeenCalled();

    // The replacement commit reuses the amended commit's own parent — this is
    // what makes it a replace, not a stack.
    const commitCreateCall = githubJsonMock.mock.calls.find(([, path]) =>
      (path as string).endsWith("/git/commits"),
    );
    expect(commitCreateCall?.[2]).toMatchObject({
      method: "POST",
      body: { parents: ["commit-0"], tree: "tree-new" },
    });

    // The ref update is forced (non-fast-forward, since the new commit's
    // parent is the grandparent, not the old HEAD).
    const refUpdateCall = githubJsonMock.mock.calls.find(([, path]) =>
      (path as string).endsWith("/git/refs/heads/main"),
    );
    expect(refUpdateCall?.[2]).toMatchObject({
      method: "PATCH",
      body: { sha: "commit-B", force: true },
    });
  });

  it("falls back when the branch has moved since our last save", async () => {
    githubJsonMock.mockImplementation(((token: string, path: string) => {
      if (path.endsWith("/git/ref/heads/main")) {
        return Promise.resolve({ object: { sha: "someone-elses-commit" } });
      }
      if (path.endsWith("/git/commits/commit-A")) {
        return Promise.resolve({ tree: { sha: "tree-base" }, parents: [] });
      }
      if (path.endsWith("/git/blobs")) return Promise.resolve({ sha: "blob-new" });
      throw new Error(`should not have been called: ${path}`);
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
    }) as any);

    const result = await amendOrAppendFile(
      "tok",
      OWNER,
      REPO,
      BRANCH,
      PATH,
      "content",
      "Update note",
      "commit-A",
      "old-blob-sha",
    );

    expect(result.amended).toBe(false);
    expect(result.commitSha).toBe("fallback-commit");
    expect(putFileContentMock).toHaveBeenCalledTimes(1);

    // #369 asserted exactly one call here — the ref read, with nothing created
    // for nothing. The ref read now overlaps the commit read and the blob
    // upload (#545, a deliberate trade for a round trip on every autosave), so
    // bailing does leave an unreferenced blob behind. That is not the property
    // worth pinning; this is: no tree, no commit, and above all no ref update
    // — nothing the branch can see.
    const wrote = githubJsonMock.mock.calls.filter(([, path]) => {
      const p = path as string;
      return (
        p.endsWith("/git/trees") || p.endsWith("/git/commits") || p.includes("/git/refs/")
      );
    });
    expect(wrote).toEqual([]);
  });

  it("falls back when the branch moves between the pre-check and the force-update", async () => {
    let refReads = 0;
    githubJsonMock.mockImplementation(((token: string, path: string) => {
      if (path.endsWith("/git/ref/heads/main")) {
        refReads += 1;
        // First read (pre-check): still ours. Second read (right before the
        // force-update): someone else has since committed.
        return Promise.resolve({
          object: { sha: refReads === 1 ? "commit-A" : "someone-elses-commit" },
        });
      }
      if (path.endsWith("/git/commits/commit-A")) {
        return Promise.resolve({ tree: { sha: "tree-base" }, parents: [] });
      }
      if (path.endsWith("/git/blobs")) return Promise.resolve({ sha: "blob-new" });
      if (path.endsWith("/git/trees")) return Promise.resolve({ sha: "tree-new" });
      if (path.endsWith("/git/commits")) return Promise.resolve({ sha: "commit-B" });
      throw new Error(`unexpected path ${path}`);
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
    }) as any);

    const result = await amendOrAppendFile(
      "tok",
      OWNER,
      REPO,
      BRANCH,
      PATH,
      "content",
      "Update note",
      "commit-A",
      "old-blob-sha",
    );

    expect(result.amended).toBe(false);
    expect(result.commitSha).toBe("fallback-commit");
    // Never reached the force-update (PATCH) call.
    const refUpdateCall = githubJsonMock.mock.calls.find(
      ([, path, opts]) =>
        (path as string).endsWith("/git/refs/heads/main") &&
        (opts as { method?: string } | undefined)?.method === "PATCH",
    );
    expect(refUpdateCall).toBeUndefined();
  });

  it("falls back cleanly when any amend step throws (e.g. force-push blocked)", async () => {
    githubJsonMock.mockImplementation(((token: string, path: string) => {
      if (path.endsWith("/git/ref/heads/main")) {
        return Promise.resolve({ object: { sha: "commit-A" } });
      }
      if (path.endsWith("/git/commits/commit-A")) {
        return Promise.resolve({ tree: { sha: "tree-base" }, parents: [] });
      }
      if (path.endsWith("/git/blobs")) return Promise.resolve({ sha: "blob-new" });
      if (path.endsWith("/git/trees")) return Promise.resolve({ sha: "tree-new" });
      if (path.endsWith("/git/commits")) return Promise.resolve({ sha: "commit-B" });
      if ((path as string).includes("/git/refs/heads/main")) {
        // Second ref read (recheck) succeeds, force-update itself fails
        // (e.g. branch protection blocking force pushes).
        return Promise.reject(new Error("403 Forbidden"));
      }
      throw new Error(`unexpected path ${path}`);
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
    }) as any);

    const result = await amendOrAppendFile(
      "tok",
      OWNER,
      REPO,
      BRANCH,
      PATH,
      "content",
      "Update note",
      "commit-A",
      "old-blob-sha",
    );

    expect(result.amended).toBe(false);
    expect(result.commitSha).toBe("fallback-commit");
    expect(putFileContentMock).toHaveBeenCalledTimes(1);
  });

  it("reads the ref and the commit and uploads the blob all at the same time", async () => {
    // An autosave takes this path every few seconds, so the three requests
    // that need nothing from each other should be one round trip rather than
    // three. Nothing after them can join: every later call needs a sha one of
    // these three produces, and the ref re-check has to sit as close to the
    // force-update as it can.
    let live = 0;
    let peak = 0;
    const overlappable = [
      "/git/ref/heads/main",
      "/git/commits/commit-A",
      "/git/blobs",
    ];
    githubJsonMock.mockImplementation(((token: string, path: string) => {
      const reply = async () => {
        if (path.endsWith("/git/ref/heads/main")) return { object: { sha: "commit-A" } };
        if (path.endsWith("/git/commits/commit-A")) {
          return { tree: { sha: "tree-base" }, parents: [{ sha: "commit-0" }] };
        }
        if (path.endsWith("/git/blobs")) return { sha: "blob-new" };
        if (path.endsWith("/git/trees")) return { sha: "tree-new" };
        if (path.endsWith("/git/commits")) return { sha: "commit-B" };
        if (path.endsWith("/git/refs/heads/main")) return {};
        throw new Error(`unexpected path ${path}`);
      };
      if (!overlappable.some((p) => path.endsWith(p))) return reply();
      live += 1;
      peak = Math.max(peak, live);
      // Yield, so two requests started together are both in flight here
      // rather than one completing before the other starts.
      return new Promise((resolve) =>
        setTimeout(() => {
          live -= 1;
          resolve(reply());
        }, 5),
      );
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
    }) as any);

    const result = await amendOrAppendFile(
      "tok",
      OWNER,
      REPO,
      BRANCH,
      PATH,
      "new content",
      "Update note",
      "commit-A",
      "old-blob-sha",
    );

    expect(result.amended).toBe(true);
    expect(peak).toBe(3);
  });
});
