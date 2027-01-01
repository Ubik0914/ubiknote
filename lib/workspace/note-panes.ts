// How the installed desktop app's window is split into panes, each with note
// tabs of its own (components/note-panes.tsx).
//
// A tree: a pane, or a row or column of parts with their shares of the room.
// A part is never a split in its parent's own direction — those are joined, so
// three panes side by side are one row of three and can be evened out together.

import { storageKey } from "@/lib/branding";

export type PaneSplit = {
  dir: "row" | "column";
  parts: PaneNode[];
  /** Each part's share, adding up to 1. */
  sizes: number[];
};
export type PaneNode = string | PaneSplit;
export type Side = "left" | "right" | "top" | "bottom";
export type Box = { x: number; y: number; w: number; h: number };

/** No smaller by splitting or by dragging a border: a note could not be read. */
export const MIN_PANE_W = 240;
export const MIN_PANE_H = 160;

/** The pane that has the window's own tabs (lib/workspace/note-tabs.ts). */
export const MAIN_PANE = "main";

export function paneIds(node: PaneNode): string[] {
  return typeof node === "string" ? [node] : node.parts.flatMap(paneIds);
}

/** Joins nested splits of one direction, and drops a split of one part. */
function joined(split: PaneSplit): PaneNode {
  if (split.parts.length === 1) return split.parts[0];
  const parts: PaneNode[] = [];
  const sizes: number[] = [];
  split.parts.forEach((part, i) => {
    if (typeof part !== "string" && part.dir === split.dir) {
      parts.push(...part.parts);
      sizes.push(...part.sizes.map((s) => s * split.sizes[i]));
    } else {
      parts.push(part);
      sizes.push(split.sizes[i]);
    }
  });
  return { dir: split.dir, parts, sizes };
}

/** `id` halved, with the pane `added` on that side of it. */
export function splitPane(node: PaneNode, id: string, side: Side, added: string): PaneNode {
  if (typeof node === "string") {
    if (node !== id) return node;
    return {
      dir: side === "left" || side === "right" ? "row" : "column",
      parts: side === "left" || side === "top" ? [added, id] : [id, added],
      sizes: [0.5, 0.5],
    };
  }
  return joined({ ...node, parts: node.parts.map((p) => splitPane(p, id, side, added)) });
}

/** The panes without `id`, whose room goes to those beside it; null when it was the only one. */
export function withoutPane(node: PaneNode, id: string): PaneNode | null {
  if (typeof node === "string") return node === id ? null : node;
  const parts: PaneNode[] = [];
  const sizes: number[] = [];
  node.parts.forEach((part, i) => {
    const left = withoutPane(part, id);
    if (left === null) return;
    parts.push(left);
    sizes.push(node.sizes[i]);
  });
  if (parts.length === 0) return null;
  const total = sizes.reduce((a, b) => a + b, 0);
  return joined({ dir: node.dir, parts, sizes: sizes.map((s) => s / total) });
}

export type Divider = {
  /** Which split, as the part numbers that lead to it, and the part before the border. */
  at: number[];
  index: number;
  dir: PaneSplit["dir"];
  /** The split's own room, and where the border stands in it. */
  box: Box;
  pos: number;
};

/** Where everything goes in `box`, in whole pixels. */
export function layOut(
  node: PaneNode,
  box: Box,
  at: number[] = [],
): { panes: Map<string, Box>; dividers: Divider[] } {
  const panes = new Map<string, Box>();
  const dividers: Divider[] = [];
  if (typeof node === "string") {
    panes.set(node, box);
    return { panes, dividers };
  }
  const row = node.dir === "row";
  const start = row ? box.x : box.y;
  const room = row ? box.w : box.h;
  let share = 0;
  let from = start;
  node.parts.forEach((part, i) => {
    share += node.sizes[i];
    const to = i === node.parts.length - 1 ? start + room : Math.round(start + room * share);
    const inner = layOut(
      part,
      row ? { ...box, x: from, w: to - from } : { ...box, y: from, h: to - from },
      [...at, i],
    );
    for (const [id, b] of inner.panes) panes.set(id, b);
    dividers.push(...inner.dividers);
    if (i < node.parts.length - 1) dividers.push({ at, index: i, dir: node.dir, box, pos: to });
    from = to;
  });
  return { panes, dividers };
}

/** The least room a part needs along `dir`. */
function least(node: PaneNode, dir: PaneSplit["dir"]): number {
  if (typeof node === "string") return dir === "row" ? MIN_PANE_W : MIN_PANE_H;
  const each = node.parts.map((p) => least(p, dir));
  return node.dir === dir ? each.reduce((a, b) => a + b, 0) : Math.max(...each);
}

function changeSplit(node: PaneNode, at: number[], change: (s: PaneSplit) => PaneSplit): PaneNode {
  if (typeof node === "string") return node;
  if (at.length === 0) return change(node);
  const [i, ...rest] = at;
  return { ...node, parts: node.parts.map((p, n) => (n === i ? changeSplit(p, rest, change) : p)) };
}

/** A border dragged to `pos`: only the two parts beside it change. */
export function moveDivider(root: PaneNode, d: Divider, pos: number): PaneNode {
  const room = d.dir === "row" ? d.box.w : d.box.h;
  const start = d.dir === "row" ? d.box.x : d.box.y;
  if (room <= 0) return root;
  return changeSplit(root, d.at, (s) => {
    const before = s.sizes.slice(0, d.index).reduce((a, b) => a + b, 0);
    const both = s.sizes[d.index] + s.sizes[d.index + 1];
    const low = least(s.parts[d.index], d.dir) / room;
    const high = both - least(s.parts[d.index + 1], d.dir) / room;
    // A window too small for both already: there is nothing to give.
    if (low > high) return s;
    const first = Math.min(high, Math.max(low, (pos - start) / room - before));
    const sizes = [...s.sizes];
    sizes[d.index] = first;
    sizes[d.index + 1] = both - first;
    return { ...s, sizes };
  });
}

/** Every part of the border's split the same size. */
export function evenOut(root: PaneNode, d: Divider): PaneNode {
  return changeSplit(root, d.at, (s) => ({ ...s, sizes: s.parts.map(() => 1 / s.parts.length) }));
}

/** What letting go at (x, y) over a pane would do with it: which side is
 * split off, "into" for its middle. A side too small to halve is not offered. */
export function dropSide(body: Box, pane: Box, x: number, y: number): Side | "into" {
  const fx = (x - body.x) / body.w;
  const fy = (y - body.y) / body.h;
  const wide = pane.w / 2 >= MIN_PANE_W;
  const tall = pane.h / 2 >= MIN_PANE_H;
  const near: [Side, number, boolean][] = [
    ["left", fx, wide],
    ["right", 1 - fx, wide],
    ["top", fy, tall],
    ["bottom", 1 - fy, tall],
  ];
  const best = near.filter(([, d, ok]) => ok && d < 0.25).sort((a, b) => a[1] - b[1])[0];
  return best ? best[0] : "into";
}

/** The half of a pane that splitting it on `side` would give away. */
export function halfOf(b: Box, side: Side): Box {
  if (side === "left") return { ...b, w: b.w / 2 };
  if (side === "right") return { ...b, x: b.x + b.w / 2, w: b.w / 2 };
  if (side === "top") return { ...b, h: b.h / 2 };
  return { ...b, y: b.y + b.h / 2, h: b.h / 2 };
}

// ── where it is kept ───────────────────────────────────────────────────────

export type Pane = {
  /** The address its frame was made with. Changing it would load it again. */
  src: string;
  /** What it shows now. */
  href: string;
};
export type PaneLayout = { root: PaneNode; active: string; panes: Record<string, Pane> };

const keyFor = (owner: string, repo: string) => storageKey(`notePanes:${owner}/${repo}`);

function isNode(v: unknown): v is PaneNode {
  if (typeof v === "string") return v !== "";
  if (typeof v !== "object" || v === null) return false;
  const s = v as Partial<PaneSplit>;
  return (
    (s.dir === "row" || s.dir === "column") &&
    Array.isArray(s.parts) &&
    Array.isArray(s.sizes) &&
    s.parts.length > 1 &&
    s.parts.length === s.sizes.length &&
    s.sizes.every((n) => typeof n === "number" && n > 0 && n <= 1) &&
    s.parts.every(isNode)
  );
}

/** What was kept, or null when it is not a layout this can draw. `base` is
 * the workspace's own address, outside which no pane is opened. */
export function parseLayout(raw: string | null, base: string): PaneLayout | null {
  if (!raw) return null;
  try {
    const v = JSON.parse(raw) as { root?: unknown; active?: unknown; hrefs?: Record<string, unknown> };
    if (!isNode(v.root)) return null;
    const ids = paneIds(v.root);
    if (new Set(ids).size !== ids.length) return null;
    const panes: Record<string, Pane> = {};
    for (const id of ids) {
      const href = v.hrefs?.[id];
      const ok = typeof href === "string" && (href === base || href.startsWith(`${base}/`));
      panes[id] = { src: ok ? href : base, href: ok ? href : base };
    }
    const active = typeof v.active === "string" && ids.includes(v.active) ? v.active : ids[0];
    return { root: v.root, active, panes };
  } catch {
    return null;
  }
}

export function readLayout(owner: string, repo: string, base: string): PaneLayout | null {
  try {
    return parseLayout(localStorage.getItem(keyFor(owner, repo)), base);
  } catch {
    return null;
  }
}

export function writeLayout(owner: string, repo: string, layout: PaneLayout | null): void {
  try {
    if (layout === null) {
      localStorage.removeItem(keyFor(owner, repo));
      return;
    }
    const hrefs = Object.fromEntries(
      paneIds(layout.root).map((id) => [id, layout.panes[id].href]),
    );
    localStorage.setItem(
      keyFor(owner, repo),
      JSON.stringify({ root: layout.root, active: layout.active, hrefs }),
    );
  } catch {
    // Not kept; the window goes on as it is.
  }
}

// ── a note being dragged ───────────────────────────────────────────────────

/** `from` is the pane whose tab it is; null from the file tree. */
export type NoteDrag = { path: string; from: string | null };

let drag: NoteDrag | null = null;
const dragListeners = new Set<() => void>();

export function setNoteDrag(next: NoteDrag | null): void {
  if (drag === next) return;
  drag = next;
  for (const l of dragListeners) l();
}
export const noteDrag = (): NoteDrag | null => drag;
export function subscribeNoteDrag(listener: () => void): () => void {
  dragListeners.add(listener);
  return () => void dragListeners.delete(listener);
}
