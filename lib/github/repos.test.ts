import { describe, expect, it } from "vitest";

import { hasNextPage } from "@/lib/github/repos";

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
