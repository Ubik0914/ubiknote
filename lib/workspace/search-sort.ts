import type { FuzzyCandidate } from "@/lib/workspace/fuzzy";

/** The search palette's sort options (mirrors workspace-shell's SearchSort). */
export type SearchSort = "name" | "name-desc" | "recent" | "recent-commit";

export type SortContext = {
  /** Paths in recently-opened order — index 0 is the most recently opened. */
  recentPaths?: string[];
  /** path → ISO date of the file's most recent commit (from recent-files). */
  commitDates?: Record<string, string>;
};

type Comparator = (a: FuzzyCandidate, b: FuzzyCandidate) => number;

function byName(a: FuzzyCandidate, b: FuzzyCandidate): number {
  return a.label.localeCompare(b.label, undefined, { sensitivity: "base" });
}

/**
 * Builds the comparator for a search-palette sort. The two recency sorts place
 * files that have a known recency first (most recent first) and leave every
 * other file **tied** (returns 0) rather than falling back to an alphabetical
 * order.
 *
 * The alphabetical fallback was the bug behind "Recently updated" always
 * surfacing files like `_index` at the top: whenever the commit-recency data
 * didn't cover a file (outside the scanned commit window, an empty/failed
 * fetch, or every file sharing one import commit), the comparator degraded to
 * `localeCompare`, which sorts underscore-prefixed names first. Returning a tie
 * instead lets the caller's own secondary order decide — fuzzy-match score when
 * a query is typed, or the stable input (tree) order for the default list — so
 * recency applies when it's known and nothing gets wrongly pinned to the top
 * when it isn't.
 */
export function makeCandidateComparator(
  sort: SearchSort,
  ctx: SortContext = {},
): Comparator {
  if (sort === "name-desc") return (a, b) => -byName(a, b);

  if (sort === "recent") {
    const rank = new Map((ctx.recentPaths ?? []).map((p, i) => [p, i] as const));
    return (a, b) => {
      const ra = rank.get(a.path);
      const rb = rank.get(b.path);
      if (ra !== undefined && rb !== undefined) return ra - rb;
      if (ra !== undefined) return -1;
      if (rb !== undefined) return 1;
      return 0;
    };
  }

  if (sort === "recent-commit") {
    const dates = ctx.commitDates ?? {};
    return (a, b) => {
      const ta = dates[a.path];
      const tb = dates[b.path];
      // ISO strings compare chronologically; newer (greater) sorts first.
      if (ta && tb) return ta < tb ? 1 : ta > tb ? -1 : 0;
      if (ta) return -1;
      if (tb) return 1;
      return 0;
    };
  }

  return byName; // "name"
}
