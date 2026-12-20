"use client";

// The last thing this browser saw of a workspace, kept so the next visit can
// draw it before GitHub has said anything.
//
// Opening a workspace is a chain of reads — access, tree, settings, repo list
// — and the layout cannot render until all of it lands. Measured against the
// stand-in GitHub at 120ms a call that is 13 calls and about 700ms cold, 145ms
// warm, with a note read on top. For all of that time the screen held grey
// boxes, and the grey boxes were the only honest thing to show, because the
// browser genuinely did not know what was in the workspace.
//
// It does know, though — it was looking at it a minute ago. This is that: the
// paths that were in the tree, written when they are known and read back by
// the Suspense fallback, which draws the sidebar's real names beside a note
// placeholder.
//
// The tree only. The open note's body used to be kept as well and painted as
// plain text, and that was the wrong trade: the words arrived early but in
// none of the note's styling — no headings, raw syntax, grey — and then
// re-drew as the real note, so the first thing anybody saw of a note was a
// version of it that was about to change. A placeholder until the note can be
// drawn properly is the steadier first paint.
//
// Three decisions worth naming.
//
// `localStorage`, not IndexedDB. The whole value is being readable *during the
// first render*, with no await, so the cached view paints on the same frame
// hydration finishes. IndexedDB is a round trip through a promise, which is
// one or two frames later — small, except that this exists to win exactly that
// kind of margin. The search index keeps the same data in IndexedDB for a
// different purpose, and the two do not share: that one is complete, cold-safe
// and large, this one is partial, instant and capped.
//
// Per device, not per Vault. This is "where this browser was", the same tier
// as the sidebar width and the open folders. Nothing here is worth a commit,
// and nothing here should follow somebody to another machine.
//
// Capped, and tolerant of anything it reads back. A workspace can have
// thousands of notes and a note can be a megabyte; `localStorage` is about
// five, shared with everything else, and a quota error on write must never be
// something the person notices. So writes are bounded and both directions
// swallow their failures — a cache that cannot be read is a slower first
// paint, which is where this started.

import { storageKey } from "@/lib/branding";

/** Paths kept per workspace. Beyond this the tree is drawn short and the rest arrives with the real one. */
const MAX_PATHS = 2000;
/**
 * Older than this and it is not drawn. Not for correctness — the real data
 * replaces whatever this showed either way — but because a snapshot from last
 * month is more likely to be a tree that has since been reorganised, and a
 * wrong tree that then rearranges itself is worse than a moment of grey.
 */
export const MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;

export type LastView = {
  /** Every note path in the tree, as the tree had them. */
  paths: string[];
  savedAt: number;
};

function keyFor(owner: string, repo: string): string {
  return storageKey(`lastView:${owner}/${repo}`);
}

/**
 * What this browser last saw of the workspace, or null.
 *
 * Returns null rather than throwing for every way this can go wrong: no
 * storage, disabled storage, a quota'd-out write that left half a string, a
 * shape written by an older version. The caller's fallback is the placeholder
 * it would have drawn anyway.
 */
export function readLastView(owner: string, repo: string): LastView | null {
  if (typeof localStorage === "undefined") return null;
  let raw: string | null;
  try {
    raw = localStorage.getItem(keyFor(owner, repo));
  } catch {
    return null;
  }
  if (!raw) return null;

  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!parsed || typeof parsed !== "object") return null;
  const v = parsed as Partial<LastView>;

  const savedAt = typeof v.savedAt === "number" ? v.savedAt : 0;
  if (!savedAt || Date.now() - savedAt > MAX_AGE_MS) return null;

  const paths = Array.isArray(v.paths)
    ? v.paths.filter((p): p is string => typeof p === "string")
    : [];

  if (paths.length === 0) return null;
  return { paths, savedAt };
}

/**
 * Remember the tree that is on screen now.
 *
 * Written whole, which also drops the note body an older version kept here:
 * the first write after an update leaves only what this version reads.
 */
export function writeLastView(
  owner: string,
  repo: string,
  next: { paths: string[] },
): void {
  if (typeof localStorage === "undefined") return;
  const paths = next.paths.slice(0, MAX_PATHS);
  if (paths.length === 0) return;

  try {
    localStorage.setItem(
      keyFor(owner, repo),
      JSON.stringify({ paths, savedAt: Date.now() } satisfies LastView),
    );
  } catch {
    // Out of quota, or storage refused. Drop this workspace's snapshot rather
    // than leaving a stale one that will be drawn as if it were current, and
    // say nothing: the cost is one slower first paint.
    try {
      localStorage.removeItem(keyFor(owner, repo));
    } catch {
      // Nothing left to try.
    }
  }
}

/**
 * Every Markdown path in a built tree, flattened.
 *
 * The tree arrives nested because that is what a sidebar draws; what the
 * snapshot keeps is the flat list, because it is smaller, it survives a
 * folder being renamed around a note, and `cachedTreeRows` rebuilds the
 * indentation from the paths anyway.
 */
export function markdownPaths(
  nodes: { path: string; type: "file" | "dir"; isMarkdown: boolean; children: unknown }[],
): string[] {
  const out: string[] = [];
  const walk = (list: typeof nodes) => {
    for (const n of list) {
      if (n.type === "dir") walk((n.children ?? []) as typeof nodes);
      else if (n.isMarkdown) out.push(n.path);
    }
  };
  walk(nodes);
  return out;
}

/**
 * The rows to draw for a cached tree: top-level entries first, then what sits
 * under the folders, to the depth a sidebar shows at a glance.
 *
 * Pure, so the shape of a cached tree can be tested without a browser. It is
 * not the real tree builder (lib/workspace/tree.ts) and does not try to be —
 * that one produces an interactive model with folders that open and close,
 * and this produces a list to look at for the moment before that arrives.
 */
export function cachedTreeRows(
  paths: string[],
  limit = 60,
): { path: string; name: string; depth: number }[] {
  const rows = paths
    .filter((p) => p.endsWith(".md"))
    .map((p) => {
      const parts = p.split("/");
      return { path: p, name: parts[parts.length - 1].replace(/\.md$/, ""), depth: parts.length - 1 };
    });
  // Shallowest first, then alphabetically, which is the order the real tree
  // settles into — so the cached rows are in the same places the real ones
  // will be, and the swap does not shuffle the list under the pointer.
  rows.sort((a, b) => a.depth - b.depth || a.path.localeCompare(b.path));
  return rows.slice(0, limit);
}
