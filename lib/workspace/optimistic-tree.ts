// Optimistic UI for the file tree: a write shows in the tree the moment it is
// asked for, not when GitHub has committed it and the page has been read back.
//
// Every write that changes the tree goes through a handful of calls in
// lib/workspace/file-api.ts and lib/workspace/save-note.ts. Each one announces
// what it is about to change (`beginTreeChange`) before its request goes out,
// and then whether it landed or failed. The shell (components/workspace-shell.tsx)
// listens, lays the pending changes over the tree it got from the server, and:
//
//  - on landing, keeps the change until the server's tree shows it too — a
//    refresh straight after a commit can still answer with the tree from
//    before it, and dropping the change then would flicker it out and back;
//  - on failure, drops it at once, so the tree goes back to how it was, and
//    the error toast (with Retry) says why.
//
// Only paths change here. What a file holds is the note view's business, and
// it has its own optimistic save (lib/workspace/note-base.ts).

import { paneHost, paneOf } from "@/lib/workspace/pane-window";
import type { TreeNode } from "@/lib/workspace/tree";
import { buildFileTree } from "@/lib/workspace/tree";

export type TreeChange =
  | { kind: "add"; path: string }
  | { kind: "remove"; path: string }
  | { kind: "move"; from: string; to: string };

/** The tree changes a batch of file operations makes. */
export function changesFromBatch(
  ops: readonly (
    | { kind: "put"; path: string }
    | { kind: "delete"; path: string }
    | { kind: "delete-dir"; path: string }
    | { kind: "move"; oldPath: string; newPath: string }
    | { kind: "move-dir"; oldPath: string; newPath: string }
  )[],
): TreeChange[] {
  return ops.map((op) => {
    switch (op.kind) {
      case "put":
        return { kind: "add", path: op.path };
      case "delete":
      case "delete-dir":
        return { kind: "remove", path: op.path };
      case "move":
      case "move-dir":
        return { kind: "move", from: op.oldPath, to: op.newPath };
    }
  });
}

const under = (path: string, root: string) => path === root || path.startsWith(`${root}/`);

/** Every file in the tree, with a folder's `.meta` marker as a file of its own. */
export function treePaths(nodes: readonly TreeNode[]): string[] {
  const out: string[] = [];
  const walk = (list: readonly TreeNode[]) => {
    for (const n of list) {
      if (n.type === "file") out.push(n.path);
      else {
        if (n.hasMeta) out.push(`${n.path}/.meta`);
        walk(n.children);
      }
    }
  };
  walk(nodes);
  return out;
}

/** The paths after the changes, in order. */
export function applyToPaths(paths: readonly string[], changes: readonly TreeChange[]): string[] {
  let set = [...paths];
  for (const c of changes) {
    if (c.kind === "add") {
      if (!set.includes(c.path)) set.push(c.path);
    } else if (c.kind === "remove") {
      set = set.filter((p) => !under(p, c.path));
    } else {
      set = set.map((p) => (under(p, c.from) ? c.to + p.slice(c.from.length) : p));
    }
  }
  return set;
}

/**
 * The tree with the changes laid over it, and (unless `mark` is false) the
 * paths they made appear marked `pending`, which the row draws as on its way. Returns the same
 * array when there is nothing to change, so nothing downstream re-renders.
 */
export function applyTreeChanges(
  nodes: TreeNode[],
  changes: readonly TreeChange[],
  { mark = true }: { mark?: boolean } = {},
): TreeNode[] {
  if (changes.length === 0) return nodes;
  const before = treePaths(nodes);
  const after = applyToPaths(before, changes);
  const had = new Set(before);
  const fresh = new Set(after.filter((p) => !had.has(p)));
  const tree = buildFileTree(after.map((path) => ({ path, mode: "100644", type: "blob" as const, sha: "" })));
  // A file is on its way when it is new; a folder, when everything in it is
  // (a folder just made, or just moved here).
  const markNode = (n: TreeNode): boolean => {
    if (n.type === "file") {
      const isNew = fresh.has(n.path);
      if (isNew) n.pending = true;
      return isNew;
    }
    let all = n.children.length > 0 || n.hasMeta;
    if (n.hasMeta && !fresh.has(`${n.path}/.meta`)) all = false;
    for (const child of n.children) if (!markNode(child)) all = false;
    if (all) n.pending = true;
    return all;
  };
  if (mark) tree.forEach(markNode);
  return tree;
}

/** True once the server's tree shows every one of the changes. */
export function isReflected(nodes: readonly TreeNode[], changes: readonly TreeChange[]): boolean {
  const paths = treePaths(nodes);
  const has = (root: string) => paths.some((p) => under(p, root));
  return changes.every((c) =>
    c.kind === "add" ? has(c.path) : c.kind === "remove" ? !has(c.path) : !has(c.from) && has(c.to),
  );
}

// ── the announcements ──────────────────────────────────────────────────────

export type PendingChange = {
  id: number;
  owner: string;
  repo: string;
  changes: TreeChange[];
};

export type TreeListener = {
  begin(change: PendingChange): void;
  landed(id: number): void;
  failed(id: number): void;
};

const listeners = new Set<TreeListener>();
// Numbers of its own for each window: one hears the changes made in its panes
// too (lib/workspace/pane-window.ts).
let nextId = paneOf() === null ? 1 : Math.floor(Math.random() * 1e9) * 1000;

/** For the window to hand to its panes. */
export const treeListeners = listeners;

export function subscribeTreeChanges(listener: TreeListener): () => void {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

/**
 * Run a write that changes the tree, announcing its changes before it is
 * sent and how it went after. Returns (or throws) whatever the write does.
 */
export async function trackTreeChange<T>(
  owner: string,
  repo: string,
  changes: TreeChange[],
  write: () => Promise<T>,
): Promise<T> {
  const told = [...listeners, ...(paneHost()?.treeListeners ?? [])];
  if (changes.length === 0 || told.length === 0) return write();
  const change: PendingChange = { id: nextId++, owner, repo, changes };
  for (const l of told) l.begin(change);
  try {
    const result = await write();
    for (const l of told) l.landed(change.id);
    return result;
  } catch (e) {
    for (const l of told) l.failed(change.id);
    throw e;
  }
}

/**
 * Show changes in the tree now for a write that is sent later — one queued
 * behind another write (components/workspace-shell.tsx runs them one at a
 * time). The tree takes the change the moment this is called; say how the
 * write went with `landed` or `failed` once it has run. Calling either a
 * second time does nothing.
 */
export function holdTreeChange(
  owner: string,
  repo: string,
  changes: TreeChange[],
): { landed: () => void; failed: () => void } {
  let resolve: () => void = () => {};
  let reject: () => void = () => {};
  const done = new Promise<void>((res, rej) => {
    resolve = res;
    reject = () => rej(new Error("write failed"));
  });
  void trackTreeChange(owner, repo, changes, () => done).catch(() => {});
  return { landed: () => resolve(), failed: () => reject() };
}
