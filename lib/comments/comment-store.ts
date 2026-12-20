// A note's comments in the app (#866): read once, kept here for everything on
// screen that shows them — the highlights in the note, the list beside it, the
// sheet on a phone — and written as operations that survive someone else
// writing first.

import { useEffect, useSyncExternalStore } from "react";

import {
  applyOp,
  commentPath,
  emptyFile,
  parseCommentFile,
  serializeCommentFile,
  type CommentFile,
  type CommentOp,
} from "@/lib/comments/comments";
import { backendFor } from "@/lib/workspace/backend";

export type CommentState = {
  file: CommentFile | null;
  /** The blob the file was read at; undefined where the backend has none, or there is no file yet. */
  sha?: string;
  exists: boolean;
  loading: boolean;
  error: string | null;
  /** The thread picked in the note or the list. */
  active: string | null;
  /** Thread id → where its passage starts on the page, or absent when detached. */
  positions: Map<string, number>;
};

const EMPTY: CommentState = {
  file: null,
  exists: false,
  loading: false,
  error: null,
  active: null,
  positions: new Map(),
};

type Key = { owner: string; repo: string; ref: string; path: string };

const states = new Map<string, CommentState>();
const listeners = new Map<string, Set<() => void>>();
const writes = new Map<string, Promise<unknown>>();
const pending = new Map<string, number>();

function keyOf(k: Key): string {
  return `${k.owner}/${k.repo}@${k.ref}:${k.path}`;
}

function get(key: string): CommentState {
  return states.get(key) ?? EMPTY;
}

function set(key: string, patch: Partial<CommentState>): void {
  states.set(key, { ...get(key), ...patch });
  for (const fn of listeners.get(key) ?? []) fn();
}

function subscribe(key: string, fn: () => void): () => void {
  if (!listeners.has(key)) listeners.set(key, new Set());
  listeners.get(key)!.add(fn);
  return () => listeners.get(key)?.delete(fn);
}

function status(e: unknown): number | undefined {
  const s = (e as { status?: unknown } | null)?.status;
  return typeof s === "number" ? s : undefined;
}

async function read(k: Key): Promise<{ file: CommentFile; sha?: string; exists: boolean }> {
  const backend = backendFor(k.owner, k.repo);
  try {
    const res = await backend.readFile({ owner: k.owner, repo: k.repo, branch: k.ref }, commentPath(k.path));
    const parsed = parseCommentFile(res.content, k.path);
    if (!parsed.ok) throw new Error(`The comments file for this note can't be read (${parsed.error}).`);
    return { file: parsed.file, sha: res.sha, exists: true };
  } catch (e) {
    if (status(e) === 404) return { file: emptyFile(k.path), exists: false };
    throw e;
  }
}

/** Read the comments again (on opening the note, on returning to the tab). */
export async function loadComments(k: Key): Promise<void> {
  const key = keyOf(k);
  if (!get(key).file) set(key, { loading: true });
  try {
    const r = await read(k);
    set(key, { ...r, loading: false, error: null });
  } catch (e) {
    set(key, { loading: false, error: e instanceof Error ? e.message : String(e) });
  }
}

/** Whether the file changed since it was read, without reading it. */
async function stale(k: Key): Promise<boolean> {
  const st = get(keyOf(k));
  const version = await backendFor(k.owner, k.repo)
    .readVersion({ owner: k.owner, repo: k.repo, branch: k.ref }, commentPath(k.path))
    .catch(() => undefined);
  if (version === undefined) return false;
  return (version ?? undefined) !== st.sha;
}

/**
 * Apply one change and save it. On a conflict (someone saved first) the file
 * is read again and the change applied to that, up to three times.
 */
export function changeComments(k: Key, op: CommentOp, message: string): Promise<void> {
  const key = keyOf(k);
  // Shown at once.
  set(key, { file: applyOp(get(key).file ?? emptyFile(k.path), op) });

  pending.set(key, (pending.get(key) ?? 0) + 1);
  const run = async () => {
    const backend = backendFor(k.owner, k.repo);
    const target = { owner: k.owner, repo: k.repo, branch: k.ref };
    for (let attempt = 0; ; attempt++) {
      // Always from the file as it is now: what someone else wrote since it
      // was read is kept, and this change goes on top of it.
      const cur = await read(k);
      const next = applyOp(cur.file, op);
      const content = serializeCommentFile(next);
      try {
        const res = cur.exists
          ? await backend.updateNote({ ...target, path: commentPath(k.path), content, message, expectedSha: cur.sha })
          : await backend.createNote({ ...target, path: commentPath(k.path), content, message });
        const left = (pending.get(key) ?? 1) - 1;
        pending.set(key, left);
        // With more changes still on their way, what shows already has them.
        set(key, { sha: res.sha, exists: true, error: null, ...(left === 0 ? { file: next } : {}) });
        return;
      } catch (e) {
        const s = status(e);
        if ((s === 409 || s === 422) && attempt < 3) continue;
        pending.set(key, Math.max(0, (pending.get(key) ?? 1) - 1));
        throw e;
      }
    }
  };
  const before = writes.get(key) ?? Promise.resolve();
  const done = before.catch(() => undefined).then(run);
  writes.set(
    key,
    done.catch(async (e: unknown) => {
      // Put the page back to what is saved, and say why.
      await loadComments(k);
      set(key, { error: e instanceof Error ? e.message : String(e) });
    }),
  );
  return done;
}

export function setActiveThread(k: Key, id: string | null): void {
  set(keyOf(k), { active: id });
}

export function setThreadPositions(k: Key, positions: Map<string, number>): void {
  const cur = get(keyOf(k)).positions;
  if (cur.size === positions.size && [...positions].every(([id, p]) => cur.get(id) === p)) return;
  set(keyOf(k), { positions });
}

export function clearCommentError(k: Key): void {
  set(keyOf(k), { error: null });
}

/**
 * The comments of a note, read on mount and again when the tab is returned to
 * or (every 45 s, on a workspace with other writers) when someone else wrote.
 */
export function useComments(k: Key, active = true): CommentState {
  const key = keyOf(k);
  const state = useSyncExternalStore(
    (fn) => subscribe(key, fn),
    () => get(key),
    () => EMPTY,
  );
  const { owner, repo, ref, path } = k;
  useEffect(() => {
    if (!active) return;
    const kk = { owner, repo, ref, path };
    if (!get(keyOf(kk)).file) void loadComments(kk);
    const recheck = () => {
      if (document.visibilityState !== "visible") return;
      void stale(kk).then((s) => {
        if (s) void loadComments(kk);
      });
    };
    document.addEventListener("visibilitychange", recheck);
    const timer = backendFor(owner, repo).capabilities.sharing ? setInterval(recheck, 45_000) : null;
    return () => {
      document.removeEventListener("visibilitychange", recheck);
      if (timer) clearInterval(timer);
    };
  }, [active, owner, repo, ref, path]);
  return state;
}
