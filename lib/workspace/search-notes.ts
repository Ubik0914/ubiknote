/**
 * Matching for `search_notes` — the part that is pure, so it can be tested
 * without a workspace.
 *
 * What a connector needs back is not the notes that match but *why* they
 * match: the lines, with their numbers, so it can decide which note to read in
 * full. Returning whole notes would put the workspace through the model's
 * context, which is the thing search exists to avoid.
 *
 * The query is matched case-insensitively. Every whitespace-separated term has
 * to appear somewhere in the note — in the path or in the body — but they need
 * not appear on the same line or in order, so "auth token" finds a note that
 * discusses tokens under an Authentication heading. A quoted "phrase" is one
 * term and must appear as written.
 */

export type NoteMatch = {
  path: string;
  /** Lines that contain at least one term, with 1-based line numbers. */
  lines: { line: number; text: string }[];
  /** Total lines that matched, which may exceed the ones returned. */
  total: number;
};

/** Longer than this and a line is cut, so one minified file cannot flood the reply. */
const MAX_LINE_CHARS = 300;

/**
 * Splits a query into terms. `"..."` groups words into one term; everything
 * else splits on whitespace. Empty input yields no terms, which matches
 * nothing rather than everything — a search with no query is a mistake, not a
 * request for the whole workspace (`list_notes` is that).
 */
export function parseQuery(query: string): string[] {
  const terms: string[] = [];
  const pattern = /"([^"]*)"|(\S+)/g;
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(query)) !== null) {
    const term = (match[1] ?? match[2] ?? "").trim().toLowerCase();
    if (term) terms.push(term);
  }
  return terms;
}

/**
 * Matches one note. Returns null when any term is missing from both the path
 * and the body.
 *
 * A note can match on its path alone — "meeting notes" should find
 * `Work/Meeting notes.md` even if the words are only in its name — and then
 * comes back with no lines, which is a true answer rather than an empty one.
 */
export function matchNote(
  path: string,
  content: string,
  terms: string[],
  { maxLines = 5 }: { maxLines?: number } = {},
): NoteMatch | null {
  if (terms.length === 0) return null;

  const haystackPath = path.toLowerCase();
  const haystackBody = content.toLowerCase();
  for (const term of terms) {
    if (!haystackPath.includes(term) && !haystackBody.includes(term)) return null;
  }

  const lines: { line: number; text: string }[] = [];
  let total = 0;
  const all = content.split("\n");
  for (let i = 0; i < all.length; i++) {
    const lower = all[i].toLowerCase();
    if (!terms.some((term) => lower.includes(term))) continue;
    total += 1;
    if (lines.length < maxLines) {
      const text = all[i].trim();
      lines.push({
        line: i + 1,
        text: text.length > MAX_LINE_CHARS ? `${text.slice(0, MAX_LINE_CHARS)}…` : text,
      });
    }
  }
  return { path, lines, total };
}

/** Renders matches as the text a model reads. */
export function formatMatches(matches: NoteMatch[], truncated: boolean): string {
  if (matches.length === 0) return "No notes matched.";
  const out: string[] = [];
  for (const match of matches) {
    out.push(match.path);
    for (const { line, text } of match.lines) out.push(`  ${line}: ${text}`);
    const hidden = match.total - match.lines.length;
    if (hidden > 0) out.push(`  … ${hidden} more matching line${hidden === 1 ? "" : "s"}`);
  }
  if (truncated) {
    out.push("", "(more notes matched than are shown — narrow the query)");
  }
  return out.join("\n");
}
