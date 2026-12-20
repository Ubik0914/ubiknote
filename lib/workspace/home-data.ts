// The workspace home's figures, computed from data the app already has: the
// note list (with each note's text), when this device last opened each note
// (lib/workspace/home-store.ts), and the dates the backend knows — last
// update and creation from the commit history on GitHub, write times in the
// browser-only store.
//
// Pure functions, so every section's rule can be read and tested on its own,
// and none of them reaches for the network or the clock.

import { aliasMap } from "@/lib/workspace/aliases";
import { registerAliases, resolveNoteTarget } from "@/lib/workspace/resolve";
import type { NoteDates } from "@/lib/workspace/backend-types";
import type { NotePreview } from "@/lib/workspace/note-preview";

export const DAY_MS = 86_400_000;

/** A note and the moment that put it in a list. */
export type DatedNote = { note: NotePreview; at: number };

function byPath(previews: readonly NotePreview[]): Map<string, NotePreview> {
  return new Map(previews.map((p) => [p.path, p]));
}

/** Notes opened on this device, most recent first. */
export function recentlyViewed(
  previews: readonly NotePreview[],
  views: Record<string, number>,
  limit = 8,
): DatedNote[] {
  const notes = byPath(previews);
  return Object.entries(views)
    .filter(([path]) => notes.has(path))
    .sort((a, b) => b[1] - a[1])
    .slice(0, limit)
    .map(([path, at]) => ({ note: notes.get(path)!, at }));
}

/** Pinned notes that still exist, in pin order. */
export function pinnedNotes(previews: readonly NotePreview[], pins: readonly string[]): NotePreview[] {
  const notes = byPath(previews);
  return pins.map((p) => notes.get(p)).filter((n): n is NotePreview => n !== undefined);
}

/**
 * Notes in the quick-capture folder (Settings → Folders), anywhere beneath it.
 * A capture folder of "" is the workspace root, which is every note — not an
 * inbox — so it answers none.
 */
export function inboxNotes(previews: readonly NotePreview[], folder: string): NotePreview[] {
  const dir = folder.replace(/^\/+|\/+$/g, "");
  if (!dir) return [];
  const prefix = `${dir.toLowerCase()}/`;
  return previews
    .filter((p) => p.path.toLowerCase().startsWith(prefix))
    .sort((a, b) => b.path.localeCompare(a.path));
}

/** Notes with a known update time, most recent first. */
export function recentlyUpdated(
  previews: readonly NotePreview[],
  updated: Record<string, number>,
  limit = 8,
): DatedNote[] {
  return previews
    .filter((p) => updated[p.path] !== undefined)
    .map((note) => ({ note, at: updated[note.path] }))
    .sort((a, b) => b.at - a.at)
    .slice(0, limit);
}

/** A small, repeatable hash: the same note and seed always land the same. */
function hash(text: string): number {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/**
 * Notes neither opened on this device nor updated for `days` days.
 *
 * The ones with a known last touch come first, oldest first. A note with no
 * date at all — never opened here, and older than the commit history the
 * backend reports — is older still as far as anyone can tell; those follow in
 * an order that changes with `seed` (the day), so the section is not the same
 * five names forever.
 */
export function staleNotes(
  previews: readonly NotePreview[],
  views: Record<string, number>,
  updated: Record<string, number>,
  now: number,
  {
    days = 90,
    limit = 5,
    seed = "",
    undatedAreOld = true,
  }: {
    days?: number;
    limit?: number;
    seed?: string;
    /**
     * Whether a note with no date is older than the dates reach. False when
     * the dates cover the whole history: a note missing from them is then
     * newer than the dates were read, not older.
     */
    undatedAreOld?: boolean;
  } = {},
): { note: NotePreview; at: number | null }[] {
  const cutoff = now - days * DAY_MS;
  const dated: { note: NotePreview; at: number }[] = [];
  const undated: NotePreview[] = [];
  for (const note of previews) {
    const last = Math.max(views[note.path] ?? -Infinity, updated[note.path] ?? -Infinity);
    if (last === -Infinity) {
      if (undatedAreOld) undated.push(note);
    }
    else if (last < cutoff) dated.push({ note, at: last });
  }
  dated.sort((a, b) => a.at - b.at);
  undated.sort((a, b) => hash(seed + a.path) - hash(seed + b.path));
  return [
    ...dated.map((d) => ({ note: d.note, at: d.at as number | null })),
    ...undated.map((note) => ({ note, at: null })),
  ].slice(0, limit);
}

const WIKI_LINK = /\[\[([^[\]|#]+)(?:#[^[\]|]*)?(?:\|[^[\]]*)?\]\]/g;

/** The notes `content` links to, resolved the way the renderer resolves them. */
export function linkedPaths(content: string, allPaths: string[]): Set<string> {
  const out = new Set<string>();
  for (const match of content.matchAll(WIKI_LINK)) {
    const target = resolveNoteTarget(match[1], allPaths);
    if (target) out.add(target);
  }
  return out;
}

export type RelatedReason = "link" | "backlink" | "tag";

/**
 * Notes related to `base`: the ones it links to, the ones that link to it,
 * and the ones sharing its tags — scored in that order of strength, so a
 * two-way link outranks a shared tag.
 */
export function relatedNotes(
  base: string,
  contents: ReadonlyMap<string, string>,
  previews: readonly NotePreview[],
  limit = 5,
): { note: NotePreview; reasons: RelatedReason[] }[] {
  const notes = byPath(previews);
  const baseNote = notes.get(base);
  const baseContent = contents.get(base);
  if (!baseNote || baseContent === undefined) return [];
  // With the notes' aliases, so `[[Alias]]` counts as a link too.
  const allPaths = registerAliases(
    [...contents.keys()],
    aliasMap([...contents].map(([path, content]) => ({ path, content }))),
  );
  const score = new Map<string, { score: number; reasons: Set<RelatedReason> }>();
  const add = (path: string, points: number, reason: RelatedReason) => {
    if (path === base || !notes.has(path)) return;
    const entry = score.get(path) ?? { score: 0, reasons: new Set<RelatedReason>() };
    entry.score += points;
    entry.reasons.add(reason);
    score.set(path, entry);
  };
  for (const target of linkedPaths(baseContent, allPaths)) add(target, 3, "link");
  for (const [path, content] of contents) {
    if (path === base || !content.includes("[[")) continue;
    if (linkedPaths(content, allPaths).has(base)) add(path, 3, "backlink");
  }
  const tags = new Set(baseNote.tags.map((t) => t.toLowerCase()));
  if (tags.size > 0) {
    for (const note of previews) {
      const shared = note.tags.filter((t) => tags.has(t.toLowerCase())).length;
      if (shared > 0) add(note.path, shared, "tag");
    }
  }
  return [...score.entries()]
    .sort((a, b) => b[1].score - a[1].score || a[0].localeCompare(b[0]))
    .slice(0, limit)
    .map(([path, entry]) => ({ note: notes.get(path)!, reasons: [...entry.reasons] }));
}

export type CategoryStat = {
  /** The top-level folder; "" for notes at the workspace root. */
  name: string;
  count: number;
  /** Notes in it updated or opened within the last `days` days. */
  active: number;
};

/**
 * Notes per top-level folder, with how many of them were touched lately. The
 * folders are the categories: the workspace is already organised by them, so
 * nothing has to be labelled for this.
 */
export function categoryStats(
  previews: readonly NotePreview[],
  updated: Record<string, number>,
  views: Record<string, number>,
  now: number,
  days = 30,
): CategoryStat[] {
  const cutoff = now - days * DAY_MS;
  const stats = new Map<string, CategoryStat>();
  for (const note of previews) {
    const slash = note.path.indexOf("/");
    const name = slash >= 0 ? note.path.slice(0, slash) : "";
    const stat = stats.get(name) ?? { name, count: 0, active: 0 };
    stat.count += 1;
    if ((updated[note.path] ?? 0) >= cutoff || (views[note.path] ?? 0) >= cutoff) stat.active += 1;
    stats.set(name, stat);
  }
  return [...stats.values()].sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
}

export type NoteStats = {
  total: number;
  /** Created in the last seven days; null when the backend cannot say. */
  createdThisWeek: number | null;
  /**
   * The count may be short: the dates reach back less than seven days, so
   * older creations this week are not in them.
   */
  createdPartial: boolean;
  updatedThisWeek: number | null;
  inbox: number;
};

export function noteStats(
  previews: readonly NotePreview[],
  dates: NoteDates,
  inboxCount: number,
  now: number,
): NoteStats {
  const weekAgo = now - 7 * DAY_MS;
  const exists = new Set(previews.map((p) => p.path));
  const within = (map: Record<string, number>) =>
    Object.entries(map).filter(([path, at]) => exists.has(path) && at >= weekAgo).length;
  let createdThisWeek: number | null = null;
  if (dates.created) {
    createdThisWeek = within(dates.created);
  } else if (dates.createdPerDay) {
    const firstDay = new Date(weekAgo);
    const from = `${firstDay.getFullYear()}-${String(firstDay.getMonth() + 1).padStart(2, "0")}-${String(firstDay.getDate()).padStart(2, "0")}`;
    createdThisWeek = Object.entries(dates.createdPerDay)
      .filter(([day]) => day > from)
      .reduce((sum, [, n]) => sum + n, 0);
  }
  const hasUpdated = Object.keys(dates.updated).length > 0;
  return {
    total: previews.length,
    createdThisWeek,
    createdPartial: dates.created !== null && dates.since !== null && dates.since > weekAgo,
    updatedThisWeek: hasUpdated ? within(dates.updated) : null,
    inbox: inboxCount,
  };
}

export type ActivityCell = { day: string; count: number; level: 0 | 1 | 2 | 3 | 4 };

/**
 * A year of days as week columns, Sunday at the top, ending with the week
 * that holds `today` — the grid a contribution graph draws. Levels split the
 * busiest day's count into quarters, so one heavy day does not wash the rest
 * of the year out to nothing.
 */
export function activityGrid(
  counts: Record<string, number>,
  today: Date,
  weeks = 53,
): { columns: (ActivityCell | null)[][]; total: number; max: number; activeDays: number } {
  const p = (n: number) => String(n).padStart(2, "0");
  const key = (d: Date) => `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
  const end = new Date(today.getFullYear(), today.getMonth(), today.getDate());
  const start = new Date(end);
  start.setDate(end.getDate() - end.getDay() - (weeks - 1) * 7);
  let max = 0;
  let total = 0;
  let activeDays = 0;
  const raw: { day: string; count: number }[][] = [];
  const cursor = new Date(start);
  for (let w = 0; w < weeks; w++) {
    const column: { day: string; count: number }[] = [];
    for (let d = 0; d < 7; d++) {
      const day = key(cursor);
      const count = cursor <= end ? counts[day] ?? 0 : -1;
      if (count > 0) {
        max = Math.max(max, count);
        total += count;
        activeDays += 1;
      }
      column.push({ day, count });
      cursor.setDate(cursor.getDate() + 1);
    }
    raw.push(column);
  }
  const level = (count: number): ActivityCell["level"] => {
    if (count <= 0 || max === 0) return 0;
    return Math.min(4, Math.ceil((count / max) * 4)) as ActivityCell["level"];
  };
  return {
    columns: raw.map((column) =>
      column.map((c) => (c.count < 0 ? null : { day: c.day, count: c.count, level: level(c.count) })),
    ),
    total,
    max,
    activeDays,
  };
}

/** Picks a note at random, never `avoid` when there is another to pick. */
export function randomNote(
  previews: readonly NotePreview[],
  avoid: string | null,
  random: () => number = Math.random,
): NotePreview | null {
  const pool = previews.length > 1 ? previews.filter((p) => p.path !== avoid) : previews;
  if (pool.length === 0) return null;
  return pool[Math.floor(random() * pool.length)];
}
