// The app's side of publishing (#867): what the workspace publishes, changing
// it, and telling the server when a write touched a published note so its
// public copy follows.
//
// The state is read once per workspace and kept here; every change answers
// with the new state, so it stays current without polling.

import type { PublishConfig } from "@/lib/publish/publish";
import { isCovered } from "@/lib/publish/publish";

export type PublishState = {
  /** The server can keep published pages (it has a shared store). */
  available: boolean;
  config: PublishConfig | null;
  /** Paths of the notes that have a public page now. */
  pages: string[];
};

const UNAVAILABLE: PublishState = { available: false, config: null, pages: [] };

const cache = new Map<string, Promise<PublishState>>();
const listeners = new Map<string, Set<(s: PublishState) => void>>();

function key(owner: string, repo: string): string {
  return `${owner.toLowerCase()}/${repo.toLowerCase()}`;
}

function publish(owner: string, repo: string, state: PublishState): void {
  cache.set(key(owner, repo), Promise.resolve(state));
  for (const fn of listeners.get(key(owner, repo)) ?? []) fn(state);
}

export function subscribePublishState(owner: string, repo: string, fn: (s: PublishState) => void): () => void {
  const k = key(owner, repo);
  if (!listeners.has(k)) listeners.set(k, new Set());
  listeners.get(k)!.add(fn);
  return () => listeners.get(k)?.delete(fn);
}

async function json<T>(res: Response): Promise<T> {
  const body = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) throw new Error(body.error || `Request failed (${res.status})`);
  return body;
}

export function readPublishState(owner: string, repo: string, force = false): Promise<PublishState> {
  const k = key(owner, repo);
  const hit = cache.get(k);
  if (hit && !force) return hit;
  const p = fetch(`/api/publish?owner=${encodeURIComponent(owner)}&repo=${encodeURIComponent(repo)}`, {
    cache: "no-store",
  })
    .then((r) => json<PublishState>(r))
    .then((s) => ({ available: !!s.available, config: s.config ?? null, pages: s.pages ?? [] }))
    .catch(() => {
      cache.delete(k);
      return UNAVAILABLE;
    });
  cache.set(k, p);
  return p;
}

type Answer = { config: PublishConfig; pages: string[]; skippedAssets?: string[] };

async function post(owner: string, repo: string, branch: string, body: Record<string, unknown>): Promise<Answer> {
  const res = await fetch("/api/publish", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ owner, repo, branch, ...body }),
  });
  const answer = await json<Answer>(res);
  publish(owner, repo, { available: true, config: answer.config, pages: answer.pages });
  return answer;
}

/** Publish (or take down) one note or a whole folder. */
export function setPublishRule(
  owner: string,
  repo: string,
  branch: string,
  kind: "note" | "folder",
  path: string,
  on: boolean,
): Promise<Answer> {
  return post(owner, repo, branch, { action: "rule", kind, path, on });
}

export function setPublishIndexable(owner: string, repo: string, branch: string, indexable: boolean): Promise<Answer> {
  return post(owner, repo, branch, { action: "settings", indexable });
}

/** Make every public copy match the rules and the repository now. */
export function resyncPublished(owner: string, repo: string, branch: string): Promise<Answer> {
  return post(owner, repo, branch, { action: "sync" });
}

// Saves arrive in bursts (autosave): the copies are refreshed once things go
// quiet, with every path touched in between.
const pendingTouch = new Map<string, { branch: string; paths: Set<string> | "all"; timer: ReturnType<typeof setTimeout> }>();
const TOUCH_DELAY_MS = 1500;

/**
 * A write to the repository touched these notes (or, with "all", moved things
 * around): re-copy the published ones. Does nothing for a workspace that
 * publishes nothing, without asking the server anything it does not already
 * know.
 */
export function notifyPublishTouched(owner: string, repo: string, branch: string, paths: string[] | "all"): void {
  if (typeof window === "undefined") return;
  const k = key(owner, repo);
  const prev = pendingTouch.get(k);
  if (prev) clearTimeout(prev.timer);
  const merged: Set<string> | "all" =
    paths === "all" || prev?.paths === "all" ? "all" : new Set([...(prev?.paths ?? []), ...paths]);
  const timer = setTimeout(() => {
    pendingTouch.delete(k);
    void flush(owner, repo, branch, merged);
  }, TOUCH_DELAY_MS);
  pendingTouch.set(k, { branch, paths: merged, timer });
}

async function flush(owner: string, repo: string, branch: string, paths: Set<string> | "all"): Promise<void> {
  const state = await readPublishState(owner, repo);
  const config = state.config;
  if (!state.available || !config || state.pages.length + config.notes.length + config.folders.length === 0) return;
  if (config.branch && config.branch !== branch) return;
  try {
    if (paths === "all") {
      await post(owner, repo, branch, { action: "sync" });
      return;
    }
    const published = new Set(state.pages);
    const relevant = [...paths].filter((p) => published.has(p) || isCovered(config, p));
    if (relevant.length) await post(owner, repo, branch, { action: "refresh", paths: relevant });
  } catch {
    // The public copy lags until the next save or a resync from the panel;
    // the write itself already succeeded.
  }
}
