/**
 * Resolves wiki-style link targets against the list of all file paths in
 * the repository. Wiki links are typically just a file name (optionally
 * without extension), so we match by exact path first, then by basename.
 */

/**
 * Lookups over one path list, built on first use and kept for as long as the
 * list itself (a WeakMap keyed by the array). Resolving used to scan the whole
 * list twice per link — fine for one note's links, and quadratic for anything
 * that resolves every link in the workspace (related notes on the home,
 * backlinks, a rename's rewrite): 1,500 notes with 40 links each was ninety
 * million comparisons and twenty seconds of a frozen tab. Each map keeps the
 * *first* path that has its key, which is what `Array.find` returned, so the
 * answers are the same ones as before.
 */
type PathIndex = {
  /** The list's length when this was built — a list grown since is rebuilt. */
  length: number;
  exact: Map<string, string>;
  mdByBase: Map<string, string>;
  anyByBase: Map<string, string>;
};

const indexes = new WeakMap<readonly string[], PathIndex>();

function indexFor(allPaths: readonly string[]): PathIndex {
  const hit = indexes.get(allPaths);
  if (hit && hit.length === allPaths.length) return hit;
  const exact = new Map<string, string>();
  const mdByBase = new Map<string, string>();
  const anyByBase = new Map<string, string>();
  for (const p of allPaths) {
    const lower = p.toLowerCase();
    if (!exact.has(lower)) exact.set(lower, p);
    const base = basename(lower);
    if (!anyByBase.has(base)) anyByBase.set(base, p);
    if (lower.endsWith(".md") && !mdByBase.has(base)) mdByBase.set(base, p);
  }
  const built = { length: allPaths.length, exact, mdByBase, anyByBase };
  indexes.set(allPaths, built);
  return built;
}

/**
 * Aliases (lib/workspace/aliases.ts) attached to a path list. Held beside the
 * list rather than passed on every call, because most callers resolve against
 * a list they were handed and never see the notes' text: whoever has the text
 * attaches the map once, and every resolution against that list sees it.
 */
const aliasesByList = new WeakMap<readonly string[], ReadonlyMap<string, string>>();

/**
 * Lets `[[Alias]]` resolve against `allPaths` to the note that declares it.
 * Returns the same list, so it can wrap the expression that builds it.
 */
export function registerAliases<T extends readonly string[]>(
  allPaths: T,
  aliases: ReadonlyMap<string, string>,
): T {
  if (aliases.size > 0) aliasesByList.set(allPaths, aliases);
  else aliasesByList.delete(allPaths);
  return allPaths;
}

/** Resolve a `[[wiki link]]` note target to a `.md` repo path, or null. */
export function resolveNoteTarget(
  target: string,
  allPaths: readonly string[],
): string | null {
  const clean = stripAnchor(target.trim());
  if (!clean) return null;

  const withMd = clean.toLowerCase().endsWith(".md") ? clean : `${clean}.md`;
  const index = indexFor(allPaths);

  // 1. Exact path match (case-insensitive).
  const exact = index.exact.get(withMd.toLowerCase());
  if (exact) return exact;

  // 2. Basename match (the most common wiki-link style).
  const byBase = index.mdByBase.get(basename(withMd).toLowerCase());
  if (byBase) return byBase;

  // 3. Another name a note declares in its frontmatter `aliases`.
  return aliasesByList.get(allPaths)?.get(clean.toLowerCase()) ?? null;
}

/** Resolve an `![[embed]]` asset target to a repo path, or null. */
export function resolveAssetTarget(
  target: string,
  allPaths: readonly string[],
): string | null {
  const clean = target.trim();
  if (!clean) return null;
  const index = indexFor(allPaths);

  const exact = index.exact.get(clean.toLowerCase());
  if (exact) return exact;

  return index.anyByBase.get(basename(clean).toLowerCase()) ?? null;
}

function basename(path: string): string {
  return path.split("/").pop() ?? path;
}

// Drop a trailing "#heading" anchor from a wiki target.
function stripAnchor(target: string): string {
  const hash = target.indexOf("#");
  return hash >= 0 ? target.slice(0, hash) : target;
}
