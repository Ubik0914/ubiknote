// What a cached search index still needs from the server.
//
// Building the index used to mean fetching every note in the workspace: one
// git-tree call plus one blob call per Markdown file. For four hundred notes
// that is four hundred and one requests and about three seconds, and it
// happened the first time the Search view was opened — and again after every
// page reload, because the index lived only in React state.
//
// A blob is immutable and named by its own hash, so a note whose SHA we already
// hold can never have changed. That makes the refresh a set difference rather
// than a refetch: ask for the tree (one request), and fetch only the blobs
// whose SHA is new to us. A session where two notes were edited costs two blob
// reads instead of four hundred, and a session where nothing changed costs
// none.

/** One entry of the workspace's Markdown tree, as the manifest reports it. */
export type IndexManifestEntry = { path: string; sha: string };

/** A note held in the cache: its content, under the SHA that content has. */
export type IndexedDocument = { path: string; sha: string; content: string };

export type IndexPlan = {
  /** Blob SHAs to fetch — the ones no cached document already carries. */
  fetch: string[];
  /**
   * Documents the cache can supply, already at their manifest path. A blob
   * reached by two paths (an exact duplicate note) is reused rather than
   * fetched twice, which is why this is keyed by SHA and not by path.
   */
  reused: IndexedDocument[];
  /** True when nothing has to be fetched at all. */
  complete: boolean;
};

/**
 * Work out which blobs still have to come from the server.
 *
 * `cached` may hold documents for paths that no longer exist, or under paths
 * that have since been renamed — neither matters, because the manifest decides
 * what the index contains and the cache is consulted only by SHA. A rename
 * therefore costs nothing: the bytes did not change, so the SHA did not either.
 */
export function planIndexRefresh(
  manifest: IndexManifestEntry[],
  cached: IndexedDocument[],
): IndexPlan {
  const byShaContent = new Map<string, string>();
  for (const doc of cached) byShaContent.set(doc.sha, doc.content);

  const reused: IndexedDocument[] = [];
  const wanted = new Set<string>();
  for (const entry of manifest) {
    const content = byShaContent.get(entry.sha);
    if (content === undefined) {
      wanted.add(entry.sha);
      continue;
    }
    reused.push({ path: entry.path, sha: entry.sha, content });
  }

  return { fetch: [...wanted], reused, complete: wanted.size === 0 };
}

/**
 * Assemble the finished index: every manifest entry, in manifest order, filled
 * from the cache or from what was just fetched.
 *
 * Manifest order rather than arrival order, so the result does not quietly
 * reshuffle between a cache hit and a cold build — search results are grouped
 * by file, and a stable order keeps them from jumping about.
 */
export function assembleIndex(
  manifest: IndexManifestEntry[],
  reused: IndexedDocument[],
  fetched: { sha: string; content: string }[],
): IndexedDocument[] {
  const bySha = new Map<string, string>();
  for (const doc of reused) bySha.set(doc.sha, doc.content);
  for (const doc of fetched) bySha.set(doc.sha, doc.content);

  const out: IndexedDocument[] = [];
  for (const entry of manifest) {
    const content = bySha.get(entry.sha);
    // A blob that could not be read is left out rather than indexed as empty:
    // an empty document matches nothing, but it also silently claims the note
    // holds nothing, which is worse than the note simply being absent.
    if (content === undefined) continue;
    out.push({ path: entry.path, sha: entry.sha, content });
  }
  return out;
}
