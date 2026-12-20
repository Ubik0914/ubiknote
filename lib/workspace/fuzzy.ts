export type FuzzyMatch = {
  score: number;
  indices: number[];
};

/**
 * fzf-style fuzzy match. Returns null if not all query chars are found in
 * order. Higher score = better match (consecutive runs, word boundaries,
 * earlier positions, shorter target).
 */
export function fuzzyMatch(query: string, target: string): FuzzyMatch | null {
  if (!query) return { score: 0, indices: [] };

  const q = query.toLowerCase();
  const t = target.toLowerCase();
  const indices: number[] = [];

  let qi = 0;
  let ti = 0;
  let score = 0;
  let consecutive = 0;
  let lastMatch = -1;

  while (qi < q.length && ti < t.length) {
    if (q[qi] === t[ti]) {
      indices.push(ti);

      let bonus = 1;
      if (lastMatch === ti - 1) {
        consecutive += 1;
        bonus += consecutive * 4;
      } else {
        consecutive = 0;
      }
      const prev = ti > 0 ? t[ti - 1] : "/";
      if (prev === "/" || prev === " " || prev === "-" || prev === "_") {
        bonus += 6;
      }
      if (target[ti] !== target[ti].toLowerCase()) bonus += 2;
      score += bonus;

      lastMatch = ti;
      qi += 1;
    }
    ti += 1;
  }

  if (qi < q.length) return null;
  score -= indices[0];
  score -= Math.floor(t.length / 20);
  return { score, indices };
}

export type FuzzyCandidate = { label: string; path: string };
export type FuzzyResult = FuzzyCandidate & FuzzyMatch;

export function fuzzyRank(
  query: string,
  items: FuzzyCandidate[],
  limit = 50,
): FuzzyResult[] {
  const out: FuzzyResult[] = [];
  for (const item of items) {
    const m = fuzzyMatch(query, item.label) ?? fuzzyMatch(query, item.path);
    if (!m) continue;
    out.push({ ...item, ...m });
  }
  out.sort((a, b) => b.score - a.score);
  return out.slice(0, limit);
}
