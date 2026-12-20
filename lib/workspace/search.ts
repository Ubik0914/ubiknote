/**
 * Workspace-wide search — the pure, browser-side matching core behind the Search
 * view (VS Code's ⌘⇧F / Ctrl+⇧F). It is deliberately read-only: it never
 * touches editor state and has no notion of "dirty". Searching, building the
 * index, toggling options — none of it mutates a note.
 *
 * The index is a list of {@link WorkspaceSearchDocument}s (each note's saved body);
 * the currently-open note can be swapped for its live editor buffer before
 * searching so unsaved edits are findable, without persisting anything.
 *
 * This module is NOT `server-only`: matching runs in the browser as the user
 * types.
 */

/** One searchable note: its path, filename, and (saved or live) body. */
export type WorkspaceSearchDocument = {
  path: string;
  fileName: string;
  content: string;
  sha?: string;
};

/** A single match within a note, with enough context to render and navigate. */
export type WorkspaceSearchMatch = {
  path: string;
  fileName: string;
  /** 1-based line number of the match. */
  line: number;
  /** 1-based column of the match start. */
  column: number;
  /** The full text of the matched line (for preview rendering). */
  lineText: string;
  /** 0-based [start, end) offsets of the match within `lineText`. */
  matchStart: number;
  matchEnd: number;
};

export type SearchMode = "plain" | "regexp";

export type SearchOptions = {
  caseSensitive: boolean;
  wholeWord: boolean;
  mode: SearchMode;
};

export type SearchResult = {
  matches: WorkspaceSearchMatch[];
  /** Number of distinct files that contain at least one match. */
  fileCount: number;
  /** Set when the query is an invalid regular expression. */
  error?: string;
  /** True when results were capped (see MAX_TOTAL_MATCHES). */
  truncated: boolean;
};

export const DEFAULT_SEARCH_OPTIONS: SearchOptions = {
  caseSensitive: false,
  wholeWord: false,
  mode: "plain",
};

// Guard rails so a broad query (or a `.*`-style regex) can't lock up the UI
// building a giant result list.
const MAX_TOTAL_MATCHES = 2000;
const MAX_MATCHES_PER_FILE = 200;

/** Escapes a string so it matches literally inside a RegExp. */
function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * Compiles the query + options into a global RegExp, or returns an error for
 * an invalid pattern. A blank query yields `{ regex: null }` with no error so
 * the caller simply shows no results (empty query never searches).
 */
export function buildSearchRegex(
  query: string,
  options: SearchOptions,
): { regex: RegExp | null; error?: string } {
  if (query.length === 0) return { regex: null };
  let source = options.mode === "regexp" ? query : escapeRegExp(query);
  if (options.wholeWord) source = `\\b(?:${source})\\b`;
  const flags = options.caseSensitive ? "g" : "gi";
  try {
    return { regex: new RegExp(source, flags) };
  } catch {
    return { regex: null, error: "Invalid regular expression" };
  }
}

/**
 * Runs the query across every document line-by-line. Returns matches grouped
 * implicitly (documents are scanned in order, matches within a document are in
 * source order), the count of files with matches, and any regex error. An
 * empty query returns no matches — it never scans.
 */
export function searchDocuments(
  documents: WorkspaceSearchDocument[],
  query: string,
  options: SearchOptions,
): SearchResult {
  const { regex, error } = buildSearchRegex(query, options);
  if (!regex) {
    return { matches: [], fileCount: 0, error, truncated: false };
  }

  const matches: WorkspaceSearchMatch[] = [];
  const filesWithMatches = new Set<string>();
  let truncated = false;

  outer: for (const doc of documents) {
    const lines = doc.content.split("\n");
    let perFile = 0;
    for (let i = 0; i < lines.length; i++) {
      const lineText = lines[i];
      // Fresh lastIndex per line; the regex is global so exec walks the line.
      regex.lastIndex = 0;
      let m: RegExpExecArray | null;
      while ((m = regex.exec(lineText)) !== null) {
        const start = m.index;
        const end = start + m[0].length;
        matches.push({
          path: doc.path,
          fileName: doc.fileName,
          line: i + 1,
          column: start + 1,
          lineText,
          matchStart: start,
          matchEnd: end,
        });
        filesWithMatches.add(doc.path);
        perFile++;
        // Zero-width matches (e.g. `a*`, `^`) would loop forever — advance.
        if (m[0].length === 0) regex.lastIndex++;
        if (matches.length >= MAX_TOTAL_MATCHES) {
          truncated = true;
          break outer;
        }
        if (perFile >= MAX_MATCHES_PER_FILE) break;
      }
      if (perFile >= MAX_MATCHES_PER_FILE) break;
    }
  }

  return { matches, fileCount: filesWithMatches.size, truncated };
}

/** Groups a flat match list by file path, preserving first-seen file order. */
export function groupMatchesByFile(
  matches: WorkspaceSearchMatch[],
): { path: string; fileName: string; matches: WorkspaceSearchMatch[] }[] {
  const groups = new Map<
    string,
    { path: string; fileName: string; matches: WorkspaceSearchMatch[] }
  >();
  for (const match of matches) {
    let group = groups.get(match.path);
    if (!group) {
      group = { path: match.path, fileName: match.fileName, matches: [] };
      groups.set(match.path, group);
    }
    group.matches.push(match);
  }
  return [...groups.values()];
}
