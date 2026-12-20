import { describe, expect, it } from "vitest";

import { GITHUB_WEB_URL } from "@/lib/github/hosts";
import { repoToOpen, type ListedRepo } from "@/lib/github/pick-repo";

function repo(
  name: string,
  pushed: string,
  connected?: boolean,
): ListedRepo {
  return {
    id: name.length,
    name,
    full_name: `me/${name}`,
    owner: { login: "me" },
    private: false,
    description: null,
    default_branch: "main",
    updated_at: pushed,
    pushed_at: pushed,
    html_url: `${GITHUB_WEB_URL}/me/${name}`,
    ...(connected === undefined ? {} : { connected }),
  };
}

describe("repoToOpen", () => {
  it("skips the newest repo when the app can't open it", () => {
    // The bug this exists for: the most-recently-pushed repo is usually not
    // one the GitHub App was granted, and opening it is an immediate 403.
    const picked = repoToOpen([
      repo("scratch", "2026-09-10T00:00:00Z", false),
      repo("notes", "2026-09-01T00:00:00Z", true),
    ]);
    expect(picked?.name).toBe("notes");
  });

  it("takes the most recently pushed of the connected ones", () => {
    const picked = repoToOpen([
      repo("old", "2026-01-01T00:00:00Z", true),
      repo("new", "2026-09-01T00:00:00Z", true),
      repo("newest-but-unreachable", "2026-09-11T00:00:00Z", false),
    ]);
    expect(picked?.name).toBe("new");
  });

  it("returns nothing when the app is on none of them", () => {
    expect(
      repoToOpen([
        repo("a", "2026-09-10T00:00:00Z", false),
        repo("b", "2026-09-09T00:00:00Z", false),
      ]),
    ).toBeUndefined();
  });

  it("still picks when connectivity is unknown, rather than refusing", () => {
    // `connected` absent everywhere means the installation list couldn't be
    // read. A failed side-check must not be able to claim you have no repos.
    const picked = repoToOpen([
      repo("old", "2026-01-01T00:00:00Z"),
      repo("new", "2026-09-01T00:00:00Z"),
    ]);
    expect(picked?.name).toBe("new");
  });

  it("falls back to updated_at when a repo has never been pushed", () => {
    const never = repo("fresh", "2026-09-05T00:00:00Z", true);
    never.pushed_at = null;
    const picked = repoToOpen([never, repo("older", "2026-01-01T00:00:00Z", true)]);
    expect(picked?.name).toBe("fresh");
  });

  it("returns nothing for an empty list", () => {
    expect(repoToOpen([])).toBeUndefined();
  });
});
