/**
 * What the workspace knows *about* its notes, as opposed to what is in them.
 *
 * Tags, `type` and `status` live in each note's own frontmatter and stay
 * there: they are the note talking about itself, they survive the vault being
 * opened by something that is not this app, and the app's search already reads
 * them (lib/workspace/tags.ts). This file is for the two things that have
 * nowhere to live in a note, plus one thing that only exists to be fast:
 *
 *  - **related** — connections a model noticed that nobody wrote down. Mixed
 *    into a note they would be indistinguishable from what its author meant.
 *  - **vocabulary** — the tags this workspace has agreed on. A decision about
 *    the whole vault, not a property of whichever note happens to carry a tag,
 *    and the thing that stops `#idea` and `#ideas` both existing.
 *  - **a copy of each note's tags/type/status, with the blob SHA it was read
 *    at** — so a question like "which notes are untagged" does not mean
 *    reading four hundred notes.
 *
 * The copy is an optimisation and nothing more. A SHA that no longer matches
 * means the note moved on and the entry is wrong; the caller re-reads the note
 * and writes the entry back. Losing `meta.json` entirely, or finding it full
 * of nonsense, costs speed and nothing else — which is the property that keeps
 * this from becoming a second place where a note's tags are *decided*.
 */

import { configPath } from "@/lib/workspace/config-dir";

/** Where it lives: `.workspace-md/meta.json`. */
export const META_FILE = configPath("meta.json");

export type NoteMetaEntry = {
  /** The note's blob SHA when these fields were read from it. */
  sha: string;
  /** A copy of the note's own frontmatter tags, lowercased for comparison. */
  tags: string[];
  type: string | null;
  status: string | null;
  /** Paths a model thought belong together with this one. */
  related: string[];
};

export type WorkspaceMeta = {
  version: 1;
  /** The tags this workspace uses, in the casing they are written in. */
  vocabulary: string[];
  notes: Record<string, NoteMetaEntry>;
};

export const EMPTY_META: WorkspaceMeta = { version: 1, vocabulary: [], notes: {} };

function stringsOf(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  const out: string[] = [];
  for (const item of value) {
    if (typeof item !== "string") continue;
    const trimmed = item.trim();
    if (trimmed) out.push(trimmed);
  }
  return out;
}

function stringOrNull(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return trimmed === "" ? null : trimmed;
}

/** Tags compare case-insensitively, the same rule lib/workspace/tags.ts uses. */
export function normalizeTag(tag: string): string {
  return tag.trim().replace(/^#/, "").toLowerCase();
}

function uniqueTags(tags: string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const tag of tags) {
    const key = normalizeTag(tag);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    out.push(key);
  }
  return out;
}

/**
 * Reads `meta.json`. Anything unreadable, or any part of it that is the wrong
 * shape, is dropped rather than thrown: this file is a cache plus two small
 * lists, and refusing to work because one entry is malformed would be the
 * cache deciding the workspace is broken.
 */
export function parseMeta(text: string | null): WorkspaceMeta {
  if (!text) return { ...EMPTY_META, vocabulary: [], notes: {} };
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return { ...EMPTY_META, vocabulary: [], notes: {} };
  }
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return { ...EMPTY_META, vocabulary: [], notes: {} };
  }
  const obj = raw as Record<string, unknown>;
  const notesRaw =
    obj.notes && typeof obj.notes === "object" && !Array.isArray(obj.notes)
      ? (obj.notes as Record<string, unknown>)
      : {};

  const notes: Record<string, NoteMetaEntry> = {};
  for (const [path, value] of Object.entries(notesRaw)) {
    if (!value || typeof value !== "object" || Array.isArray(value)) continue;
    const entry = value as Record<string, unknown>;
    const sha = typeof entry.sha === "string" ? entry.sha : "";
    notes[path] = {
      sha,
      tags: uniqueTags(stringsOf(entry.tags)),
      type: stringOrNull(entry.type),
      status: stringOrNull(entry.status),
      related: stringsOf(entry.related),
    };
  }

  return {
    version: 1,
    // Kept in the casing they were written in — the vocabulary is what a
    // person reads, while comparison is always on the normalized form.
    vocabulary: stringsOf(obj.vocabulary).filter(
      (tag, i, all) =>
        all.findIndex((other) => normalizeTag(other) === normalizeTag(tag)) === i,
    ),
    notes,
  };
}

/** Serialises it the way the app's other config files are written: stable and readable. */
export function serializeMeta(meta: WorkspaceMeta): string {
  const notes: Record<string, NoteMetaEntry> = {};
  for (const path of Object.keys(meta.notes).sort()) notes[path] = meta.notes[path];
  return `${JSON.stringify({ version: 1, vocabulary: meta.vocabulary, notes }, null, 2)}\n`;
}

export type MetaUpdate = {
  path: string;
  sha?: string;
  tags?: string[];
  type?: string | null;
  status?: string | null;
  related?: string[];
};

/**
 * Applies updates, entry by entry. A field that is not mentioned keeps what it
 * had: a call that only knows the related notes must not erase the tags.
 *
 * Every tag that goes past here joins the vocabulary, so the list grows by use
 * rather than by being curated — which is the only way it stays true.
 */
export function mergeMeta(meta: WorkspaceMeta, updates: MetaUpdate[]): WorkspaceMeta {
  const notes = { ...meta.notes };
  const vocabulary = [...meta.vocabulary];
  const known = new Set(vocabulary.map(normalizeTag));

  for (const update of updates) {
    const previous = notes[update.path];
    const entry: NoteMetaEntry = {
      sha: update.sha ?? previous?.sha ?? "",
      tags: update.tags ? uniqueTags(update.tags) : (previous?.tags ?? []),
      type: update.type !== undefined ? stringOrNull(update.type) : (previous?.type ?? null),
      status:
        update.status !== undefined ? stringOrNull(update.status) : (previous?.status ?? null),
      related: update.related ? [...new Set(update.related)] : (previous?.related ?? []),
    };
    notes[update.path] = entry;
    for (const tag of update.tags ?? []) {
      const key = normalizeTag(tag);
      if (!key || known.has(key)) continue;
      known.add(key);
      vocabulary.push(tag.trim().replace(/^#/, ""));
    }
  }

  return { version: 1, vocabulary, notes };
}

/** Drops entries for notes that are no longer in the workspace. */
export function pruneMeta(meta: WorkspaceMeta, paths: Iterable<string>): WorkspaceMeta {
  const live = new Set(paths);
  const notes: Record<string, NoteMetaEntry> = {};
  for (const [path, entry] of Object.entries(meta.notes)) {
    if (live.has(path)) notes[path] = entry;
  }
  return { ...meta, notes };
}

/**
 * The notes whose copy cannot be trusted: never recorded, or recorded against
 * a blob that is not the one there now.
 */
export function staleNotes(
  meta: WorkspaceMeta,
  manifest: { path: string; sha: string }[],
): string[] {
  const out: string[] = [];
  for (const { path, sha } of manifest) {
    const entry = meta.notes[path];
    if (!entry || entry.sha !== sha) out.push(path);
  }
  return out;
}

export type MetaQuery = {
  /** All of these tags, compared case-insensitively. */
  tags?: string[];
  type?: string;
  status?: string;
  /** Only notes under this folder. */
  folder?: string;
  /** Only notes carrying no tags at all. */
  untagged?: boolean;
  /** Only notes this one is related to, in either direction. */
  relatedTo?: string;
};

export function isEmptyQuery(query: MetaQuery): boolean {
  return (
    (query.tags?.length ?? 0) === 0 &&
    !query.type &&
    !query.status &&
    !query.folder &&
    !query.untagged &&
    !query.relatedTo
  );
}

/** Whether one note answers a query. `relatedTo` also matches the other direction. */
export function matchesMetaQuery(
  path: string,
  entry: NoteMetaEntry,
  query: MetaQuery,
  relatedFrom?: Set<string>,
): boolean {
  if (query.folder) {
    const prefix = query.folder.replace(/\/+$/, "");
    if (prefix && !path.startsWith(`${prefix}/`)) return false;
  }
  if (query.untagged && entry.tags.length > 0) return false;
  if (query.tags?.length) {
    const have = new Set(entry.tags.map(normalizeTag));
    for (const tag of query.tags) {
      if (!have.has(normalizeTag(tag))) return false;
    }
  }
  if (query.type && (entry.type ?? "").toLowerCase() !== query.type.toLowerCase()) return false;
  if (query.status && (entry.status ?? "").toLowerCase() !== query.status.toLowerCase()) {
    return false;
  }
  if (query.relatedTo) {
    const mine = entry.related.includes(query.relatedTo);
    const theirs = relatedFrom?.has(path) ?? false;
    if (!mine && !theirs) return false;
  }
  return true;
}

/** The paths `path` names as related, for the other direction of a relatedTo query. */
export function relatedFrom(meta: WorkspaceMeta, path: string): Set<string> {
  return new Set(meta.notes[path]?.related ?? []);
}

export type TagCount = { tag: string; count: number };

/**
 * The vocabulary with how many notes use each, most used first. A tag in the
 * vocabulary that nothing carries is still listed, at zero: that is how a
 * rename shows up as finished rather than as a tag that was never there.
 */
export function tagCounts(meta: WorkspaceMeta): TagCount[] {
  const counts = new Map<string, number>();
  for (const tag of meta.vocabulary) counts.set(normalizeTag(tag), 0);
  for (const entry of Object.values(meta.notes)) {
    for (const tag of entry.tags) {
      const key = normalizeTag(tag);
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }
  }
  const display = new Map(meta.vocabulary.map((tag) => [normalizeTag(tag), tag]));
  return [...counts.entries()]
    .map(([key, count]) => ({ tag: display.get(key) ?? key, count }))
    .sort((a, b) => b.count - a.count || a.tag.localeCompare(b.tag));
}

/** The distinct values of one field, with counts — `type` and `status` on the way in. */
export function fieldCounts(
  meta: WorkspaceMeta,
  field: "type" | "status",
): { value: string; count: number }[] {
  const counts = new Map<string, number>();
  for (const entry of Object.values(meta.notes)) {
    const value = entry[field];
    if (!value) continue;
    counts.set(value, (counts.get(value) ?? 0) + 1);
  }
  return [...counts.entries()]
    .map(([value, count]) => ({ value, count }))
    .sort((a, b) => b.count - a.count || a.value.localeCompare(b.value));
}
