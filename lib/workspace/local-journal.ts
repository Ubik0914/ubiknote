"use client";

// Undo for the local workspace (#880).
//
// A repository can take back a delete, a move or a rename by reverting the
// commit it made. The local workspace makes no commits, so it keeps its own
// record instead: what every file an operation touched held before it, and
// what it holds after. The record's id stands in for a commit SHA — the
// backend returns it as `commitSha`, and `revert` takes it back — so the tree's
// Undo works the same way on both.
//
// Undo restores only the files the operation left as they still are. A note
// edited since keeps the edit, and Undo says how many it left alone, rather
// than reaching past someone's later typing to put back an older version.
//
// Kept in memory, for this tab: an Undo is offered for a few seconds after the
// operation, so a record that outlived a reload would have no button to use it.

import {
  deleteFile,
  getFile,
  getMedia,
  listFiles,
  listPaths,
  putFile,
  putMedia,
} from "@/lib/workspace/local-store";

type Held = string | Blob | null;

type Entry = {
  before: Map<string, Held>;
  after: Map<string, Held>;
};

const MAX_ENTRIES = 20;
const entries = new Map<string, Entry>();
let counter = 0;

/** Ids the journal hands out, which `revert` recognises. */
export function isJournalId(id: string): boolean {
  return id.startsWith("local-");
}

/** Where an operation reaches: single files, and whole folders. */
export type JournalScope = { paths: string[]; dirs: string[] };

function inScope(path: string, scope: JournalScope): boolean {
  return scope.paths.includes(path) || scope.dirs.some((d) => path === d || path.startsWith(`${d}/`));
}

/**
 * The workspace as it is: every note's text — a rename rewrites links in
 * notes the operation never named, so all of them are read; the store keeps
 * them in memory already — and the attachments in scope, by their bytes.
 */
async function capture(scope: JournalScope): Promise<Map<string, Held>> {
  const out = new Map<string, Held>();
  const files = await listFiles();
  const text = new Set<string>();
  for (const f of files) {
    out.set(f.path, f.content);
    text.add(f.path);
  }
  for (const path of await listPaths()) {
    if (text.has(path) || !inScope(path, scope)) continue;
    out.set(path, await getMedia(path));
  }
  return out;
}

function same(a: Held | undefined, b: Held | undefined): boolean {
  if (a === undefined || a === null) return b === undefined || b === null;
  if (b === undefined || b === null) return false;
  if (typeof a === "string" || typeof b === "string") return a === b;
  return a.size === b.size && a.type === b.type;
}

/**
 * Runs `operation` and records what it changed. Resolves to the record's id,
 * or null when nothing changed (there is nothing to undo).
 */
export async function journaled<T>(
  scope: JournalScope,
  operation: () => Promise<T>,
): Promise<{ result: T; id: string | null }> {
  const before = await capture(scope);
  const result = await operation();
  const after = await capture(scope);
  const changed = new Set<string>();
  for (const path of new Set([...before.keys(), ...after.keys()])) {
    if (!same(before.get(path), after.get(path))) changed.add(path);
  }
  if (changed.size === 0) return { result, id: null };
  const entry: Entry = { before: new Map(), after: new Map() };
  for (const path of changed) {
    entry.before.set(path, before.get(path) ?? null);
    entry.after.set(path, after.get(path) ?? null);
  }
  counter += 1;
  const id = `local-${Date.now().toString(36)}-${counter}`;
  entries.set(id, entry);
  while (entries.size > MAX_ENTRIES) entries.delete(entries.keys().next().value!);
  return { result, id };
}

export class JournalRevertError extends Error {}

/**
 * Puts back what the operation `id` changed. Files changed again since are
 * left as they are; if there were any, this throws after restoring the rest,
 * with how many it left.
 */
export async function revertJournal(id: string): Promise<void> {
  const entry = entries.get(id);
  if (!entry) throw new JournalRevertError("This change can no longer be undone.");
  entries.delete(id);
  let kept = 0;
  // Writes first, deletes last: a move is undone by recreating the old path
  // before the new one goes, so the note is never missing from both.
  const order = [...entry.before.keys()].sort(
    (a, b) => Number(entry.before.get(a) === null) - Number(entry.before.get(b) === null),
  );
  for (const path of order) {
    const wanted = entry.before.get(path) ?? null;
    const expected = entry.after.get(path) ?? null;
    const now: Held = typeof expected === "string" || typeof wanted === "string"
      ? await getFile(path)
      : await getMedia(path);
    if (!same(now, expected)) {
      kept += 1;
      continue;
    }
    if (wanted === null) await deleteFile(path);
    else if (typeof wanted === "string") await putFile(path, wanted);
    else await putMedia(path, wanted);
  }
  if (kept > 0) {
    throw new JournalRevertError(
      kept === 1
        ? "Restored, except 1 file that was changed afterwards."
        : `Restored, except ${kept} files that were changed afterwards.`,
    );
  }
}

/** For tests: forget every record. */
export function resetJournal(): void {
  entries.clear();
}
