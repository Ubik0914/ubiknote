// The command palette's second half: notes found by what they say, not by
// their name.
//
// The palette matches note names as you type. Below those it now lists the
// notes whose *text* matches — one row per note, with the first line that
// matched and how many more there are — and, for a query that starts with
// `#`, the notes carrying that tag. Obsidian's search does both; the palette
// had lost its workspace-wide search when the sidebar's Search view went
// (#767), which left the content index (lib/workspace/search-index.ts) with
// nothing to search it from.
//
// Pure, so the matching is tested on its own. The notes come from whichever
// backend the workspace is on (components/use-workspace-notes.ts).

import { searchDocuments, type SearchOptions } from "@/lib/workspace/search";
import { extractTags } from "@/lib/workspace/tags";

export type PaletteNote = { path: string; content: string };

export type BodyHit = {
  path: string;
  /** The note's name, as the palette shows it. */
  label: string;
  /** 1-based line of the first match, for opening the note there. */
  line: number;
  /** The text to show: a window of the matched line, or the note's tags. */
  text: string;
  /** [start, end) of the match within `text`, when there is one to light up. */
  match: [number, number] | null;
  /** Matches in this note beyond the one shown. */
  more: number;
};

export type BodySearch = { kind: "text" | "tag"; hits: BodyHit[]; truncated: boolean };

/** Body search starts at this many characters, so one letter does not list every note. */
export const MIN_BODY_QUERY = 2;
/** Rows of body results at most; the palette is not the place for hundreds. */
export const MAX_BODY_HITS = 30;
/** Characters of a long line kept before the match, so the match is in view. */
const LEAD = 24;
const SNIPPET = 120;

const OPTIONS: SearchOptions = { caseSensitive: false, wholeWord: false, mode: "plain" };

export function noteLabel(path: string): string {
  const name = path.slice(path.lastIndexOf("/") + 1);
  return name.replace(/\.(md|markdown)$/i, "");
}

/** A window of `line` around [start, end), with the offsets moved to match. */
export function snippet(line: string, start: number, end: number): { text: string; match: [number, number] } {
  const lead = line.length - line.trimStart().length;
  let from = Math.max(lead, start - LEAD);
  // Start on a word boundary where there is one close by.
  if (from > lead) {
    const space = line.lastIndexOf(" ", from);
    if (space !== -1 && start - space <= LEAD + 8) from = space + 1;
  }
  const to = Math.min(line.length, Math.max(end, from + SNIPPET));
  const prefix = from > lead ? "…" : "";
  const suffix = to < line.length ? "…" : "";
  const text = prefix + line.slice(from, to) + suffix;
  const offset = prefix.length - from;
  return { text, match: [start + offset, end + offset] };
}

/**
 * The notes `query` finds by content. `#tag` lists notes carrying a matching
 * tag (frontmatter `tags` or inline `#tag`); anything else is a plain,
 * case-insensitive text search. Notes listed in `exclude` (already shown by
 * name) are left out, so one note is not offered twice.
 */
export function searchBodies(
  notes: readonly PaletteNote[],
  query: string,
  exclude: ReadonlySet<string> = new Set(),
): BodySearch {
  const q = query.trim();
  if (q.startsWith("#")) return searchTags(notes, q.slice(1), exclude);
  if (q.length < MIN_BODY_QUERY) return { kind: "text", hits: [], truncated: false };

  const docs = notes
    .filter((n) => !exclude.has(n.path))
    .map((n) => ({ path: n.path, fileName: noteLabel(n.path), content: n.content }));
  const result = searchDocuments(docs, q, OPTIONS);

  const byPath = new Map<string, BodyHit>();
  for (const m of result.matches) {
    const hit = byPath.get(m.path);
    if (hit) {
      hit.more += 1;
      continue;
    }
    const { text, match } = snippet(m.lineText, m.matchStart, m.matchEnd);
    byPath.set(m.path, { path: m.path, label: m.fileName, line: m.line, text, match, more: 0 });
  }
  // Notes that say it most come first; ties keep the order notes are listed in.
  const hits = [...byPath.values()].sort((a, b) => b.more - a.more);
  return {
    kind: "text",
    hits: hits.slice(0, MAX_BODY_HITS),
    truncated: result.truncated || hits.length > MAX_BODY_HITS,
  };
}

function searchTags(notes: readonly PaletteNote[], term: string, exclude: ReadonlySet<string>): BodySearch {
  const t = term.trim().toLowerCase();
  const hits: BodyHit[] = [];
  for (const note of notes) {
    if (exclude.has(note.path)) continue;
    const tags = extractTags(note.content);
    const matching = t === "" ? tags : tags.filter((tag) => tag.toLowerCase().includes(t));
    if (matching.length === 0) continue;
    const shown = matching.map((tag) => `#${tag}`).join("  ");
    const first = matching[0].toLowerCase();
    const at = t === "" ? -1 : first.indexOf(t);
    hits.push({
      path: note.path,
      label: noteLabel(note.path),
      line: tagLine(note.content, matching[0]),
      text: shown,
      // Light up the typed part inside the first tag shown (after its `#`).
      match: at === -1 ? null : [1 + at, 1 + at + t.length],
      more: 0,
    });
  }
  hits.sort((a, b) => a.label.localeCompare(b.label));
  return { kind: "tag", hits: hits.slice(0, MAX_BODY_HITS), truncated: hits.length > MAX_BODY_HITS };
}

/** The line a tag is first written on (1 when it is only in the frontmatter list). */
function tagLine(content: string, tag: string): number {
  const lines = content.split("\n");
  const needle = `#${tag}`.toLowerCase();
  const at = lines.findIndex((l) => l.toLowerCase().includes(needle));
  return at === -1 ? 1 : at + 1;
}
