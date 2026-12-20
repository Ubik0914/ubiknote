import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/github/client", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/github/client")>();
  return { ...actual, githubJson: vi.fn() };
});

import { githubJson } from "@/lib/github/client";

import { getAllowedRepoIds } from "./repo-access";

const githubJsonMock = vi.mocked(githubJson);

/**
 * Answers the two endpoints getAllowedRepoIds reads, from a description of the
 * installations: `{ [installationId]: repoCount }`. Repository ids are
 * `installationId * 1000 + n`, so which installation an id came from is
 * visible in the result.
 */
function serve(installations: Record<number, number>): string[] {
  const asked: string[] = [];
  githubJsonMock.mockImplementation(async (_token: string, path: string) => {
    asked.push(path);
    if (path.startsWith("/user/installations?")) {
      return {
        installations: Object.keys(installations).map((id) => ({ id: Number(id) })),
      } as never;
    }
    const match = path.match(/^\/user\/installations\/(\d+)\/repositories\?.*page=(\d+)/);
    if (!match) throw new Error(`unexpected path ${path}`);
    const id = Number(match[1]);
    const page = Number(match[2]);
    const total = installations[id];
    const repositories = [];
    for (let n = (page - 1) * 100; n < Math.min(page * 100, total); n++) {
      repositories.push({ id: id * 1000 + n });
    }
    return { total_count: total, repositories } as never;
  });
  return asked;
}

const expected = (installations: Record<number, number>, cap = 1000) => {
  const ids = new Set<number>();
  for (const [id, total] of Object.entries(installations)) {
    for (let n = 0; n < Math.min(total, cap); n++) ids.add(Number(id) * 1000 + n);
  }
  return ids;
};

// The allowlist is the authorization boundary: a repo missing from this set is
// a 403. Reading the pages concurrently is only acceptable if the set that
// comes out is exactly the set the serial loop produced, so these pin the set
// and the requests it took — not the order they arrived in.
describe("getAllowedRepoIds", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("collects every repo across several installations and pages", async () => {
    const installations = { 11: 250, 22: 40, 33: 100 };
    const asked = serve(installations);

    const ids = await getAllowedRepoIds("token-multi");

    expect(ids).toEqual(expected(installations));
    // One installation list, then one request per page that exists: 3 + 1 + 1.
    expect(asked).toHaveLength(6);
    expect(asked.filter((p) => p.includes("/11/repositories"))).toHaveLength(3);
    expect(asked.filter((p) => p.includes("/22/repositories"))).toHaveLength(1);
    expect(asked.filter((p) => p.includes("/33/repositories"))).toHaveLength(1);
  });

  it("asks for exactly one page when the first one covers the count", async () => {
    // 100 repos in a 100-per-page read is the boundary the old loop's
    // `page * 100 >= total_count` check turned on.
    const asked = serve({ 44: 100 });

    const ids = await getAllowedRepoIds("token-exact");

    expect(ids.size).toBe(100);
    expect(asked.filter((p) => p.includes("repositories"))).toHaveLength(1);
  });

  it("handles an installation with no repositories", async () => {
    const asked = serve({ 55: 0 });

    const ids = await getAllowedRepoIds("token-empty");

    expect(ids.size).toBe(0);
    expect(asked.filter((p) => p.includes("repositories"))).toHaveLength(1);
  });

  it("stops at ten pages however many the installation claims", async () => {
    const asked = serve({ 66: 5_000 });

    const ids = await getAllowedRepoIds("token-huge");

    expect(ids.size).toBe(1_000);
    expect(asked.filter((p) => p.includes("repositories"))).toHaveLength(10);
  });

  it("fails rather than returning a short allowlist when a page cannot be read", async () => {
    serve({ 77: 250 });
    const original = githubJsonMock.getMockImplementation()!;
    githubJsonMock.mockImplementation(async (token: string, path: string) => {
      if (path.includes("page=3")) throw new Error("boom");
      return original(token, path);
    });

    // A partial set would silently deny access to real repositories, so the
    // read must throw and leave nothing cached.
    await expect(getAllowedRepoIds("token-failing")).rejects.toThrow("boom");
  });
});
