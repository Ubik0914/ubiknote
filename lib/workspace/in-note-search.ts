import { buildOutline } from "@/lib/markdown/outline";

/** One line of a note that answers a search inside it. */
export type InNoteHit = {
  /** 1-based source line, as `?line=` and the `reveal-line` event take it. */
  line: number;
  /** What to show: the line, or the part of a long one around the match. */
  text: string;
  /** The match within `text`, as [start, end), or null for a heading listed without a query. */
  match: [number, number] | null;
  /** Set for a heading: its level. */
  level?: number;
};

const SNIPPET = 120;

/**
 * Search one note's text, for the search palette's in-note mode.
 *
 * With a query: every line holding it (case-insensitive), in order, the long
 * ones cut down to the stretch around the match. Without one: the note's
 * headings, so the mode is a way to jump within the note before anything is
 * typed.
 */
export function searchInNote(text: string, query: string, limit = 100): InNoteHit[] {
  const q = query.trim().toLowerCase();
  if (!q) {
    return buildOutline(text)
      .slice(0, limit)
      .map((h) => ({ line: h.line, text: h.text, match: null, level: h.level }));
  }
  const hits: InNoteHit[] = [];
  const lines = text.split("\n");
  for (let i = 0; i < lines.length && hits.length < limit; i++) {
    const raw = lines[i].replace(/\r$/, "");
    const at = raw.toLowerCase().indexOf(q);
    if (at === -1) continue;
    let start = 0;
    let shown = raw;
    if (raw.length > SNIPPET) {
      start = Math.max(0, Math.min(at - 30, raw.length - SNIPPET));
      shown = raw.slice(start, start + SNIPPET);
      if (start > 0) shown = `…${shown}`;
      if (start + SNIPPET < raw.length) shown = `${shown}…`;
    }
    const offset = at - start + (start > 0 ? 1 : 0);
    hits.push({ line: i + 1, text: shown, match: [offset, offset + q.length] });
  }
  return hits;
}
