import { afterEach, describe, expect, it, vi } from "vitest";

import { addRepoToInstallation, hasNextPage } from "@/lib/github/repos";
import type { GithubRepo } from "@/lib/github/types";

// Whether the repository list keeps paging comes down to reading this one
// header, so it is worth pinning the shapes GitHub actually sends.
describe("hasNextPage", () => {
  it("sees a next page", () => {
    expect(
      hasNextPage(
        '<https://api.github.com/user/repos?page=2>; rel="next", ' +
          '<https://api.github.com/user/repos?page=5>; rel="last"',
      ),
    ).toBe(true);
  });

  it("stops on the last page, where only prev and first are offered", () => {
    expect(
      hasNextPage(
        '<https://api.github.com/user/repos?page=4>; rel="prev", ' +
          '<https://api.github.com/user/repos?page=1>; rel="first"',
      ),
    ).toBe(false);
  });

  it("is not fooled by a url that merely contains the word next", () => {
    expect(
      hasNextPage('<https://api.github.com/user/repos?cursor=next>; rel="prev"'),
    ).toBe(false);
  });

  it("accepts the unquoted and loosely spaced forms RFC 8288 allows", () => {
    expect(hasNextPage("<https://x/1>; rel=next")).toBe(true);
    expect(hasNextPage('<https://x/1> ;  rel = "NEXT"')).toBe(true);
  });

  it("treats a missing header as the end", () => {
    expect(hasNextPage(null)).toBe(false);
    expect(hasNextPage(undefined)).toBe(false);
    expect(hasNextPage("")).toBe(false);
  });
});

describe("addRepoToInstallation", () => {
  afterEach(() => vi.unstubAllGlobals());

  const repo = { id: 9, owner: { login: "Me" } } as unknown as GithubRepo;

  async function methodsSent(repository_selection: "all" | "selected"): Promise<string[]> {
    const sent: string[] = [];
    vi.stubGlobal("fetch", async (_url: string, init?: RequestInit) => {
      sent.push(init?.method ?? "GET");
      return Response.json({
        installations: [{ id: 5, account: { login: "me" }, repository_selection }],
      });
    });
    await addRepoToInstallation("token", repo);
    return sent;
  }

  it("adds the repository when the App is limited to selected ones", async () => {
    expect(await methodsSent("selected")).toEqual(["GET", "PUT"]);
  });

  it("asks for nothing when the App already has every repository", async () => {
    expect(await methodsSent("all")).toEqual(["GET"]);
  });
});
