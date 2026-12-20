import { describe, expect, it } from "vitest";

import type { FuzzyCandidate } from "@/lib/workspace/fuzzy";
import { makeCandidateComparator } from "@/lib/workspace/search-sort";

const c = (label: string, path = `${label}.md`): FuzzyCandidate => ({ label, path });

/** Sort a fresh copy so the stable-order assertions are meaningful. */
function sorted(
  items: FuzzyCandidate[],
  ...args: Parameters<typeof makeCandidateComparator>
): string[] {
  return items.slice().sort(makeCandidateComparator(...args)).map((i) => i.label);
}

describe("makeCandidateComparator", () => {
  const items = [c("_index"), c("banana"), c("apple")];

  it("sorts by name (A-Z)", () => {
    expect(sorted(items, "name")).toEqual(["_index", "apple", "banana"]);
  });

  it("sorts by name (Z-A)", () => {
    expect(sorted(items, "name-desc")).toEqual(["banana", "apple", "_index"]);
  });

  describe("recent (opened)", () => {
    it("orders by recently-opened, most recent first", () => {
      expect(
        sorted(items, "recent", { recentPaths: ["banana.md", "apple.md"] }),
      ).toEqual(["banana", "apple", "_index"]);
    });

    it("leaves un-opened files in stable input order (no _index pinning)", () => {
      // Only banana was opened; apple and _index are tied → keep input order.
      expect(sorted(items, "recent", { recentPaths: ["banana.md"] })).toEqual([
        "banana",
        "_index",
        "apple",
      ]);
    });

    it("is a no-op tie when nothing was opened", () => {
      expect(sorted(items, "recent", { recentPaths: [] })).toEqual([
        "_index",
        "banana",
        "apple",
      ]);
    });
  });

  describe("recent-commit (updated)", () => {
    it("orders by commit date, newest first", () => {
      const commitDates = {
        "apple.md": "2026-01-03T00:00:00Z",
        "banana.md": "2026-01-01T00:00:00Z",
        "_index.md": "2026-01-02T00:00:00Z",
      };
      expect(sorted(items, "recent-commit", { commitDates })).toEqual([
        "apple",
        "_index",
        "banana",
      ]);
    });

    it("places files with a known date before files without one", () => {
      const commitDates = { "banana.md": "2026-01-01T00:00:00Z" };
      expect(sorted(items, "recent-commit", { commitDates })).toEqual([
        "banana",
        "_index",
        "apple",
      ]);
    });

    it("does NOT pin _index to the top when there is no commit data", () => {
      // Regression: an empty map used to fall back to alphabetical, surfacing
      // `_index` first every time. Now everything ties → stable input order.
      expect(sorted(items, "recent-commit", { commitDates: {} })).toEqual([
        "_index",
        "banana",
        "apple",
      ]);
      expect(sorted(items, "recent-commit")).toEqual(["_index", "banana", "apple"]);
    });

    it("ties files that share a commit date (e.g. one import commit)", () => {
      const date = "2026-01-01T00:00:00Z";
      const commitDates = { "apple.md": date, "banana.md": date, "_index.md": date };
      // All equal → stable input order, not alphabetical.
      expect(sorted(items, "recent-commit", { commitDates })).toEqual([
        "_index",
        "banana",
        "apple",
      ]);
    });
  });
});
