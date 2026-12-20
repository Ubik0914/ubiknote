// JSON Canvas (https://jsoncanvas.org, the `.canvas` files Obsidian writes) —
// reading, writing and the geometry of drawing one (#870). No DOM here.
//
// A file is read leniently and written back with everything it had: unknown
// keys on the file, on a node or on an edge are kept as they were, so a canvas
// made by Obsidian or by a plugin round-trips through this app with only what
// was changed here changed.

export type CanvasColor = string; // "1"–"6" (preset) or "#rrggbb"
export type Side = "top" | "right" | "bottom" | "left";
export type EndShape = "none" | "arrow";

type Common = {
  id: string;
  x: number;
  y: number;
  width: number;
  height: number;
  color?: CanvasColor;
  [key: string]: unknown;
};

export type TextNode = Common & { type: "text"; text: string };
export type FileNode = Common & { type: "file"; file: string; subpath?: string };
export type LinkNode = Common & { type: "link"; url: string };
export type GroupNode = Common & { type: "group"; label?: string; background?: string; backgroundStyle?: string };
export type CanvasNode = TextNode | FileNode | LinkNode | GroupNode;

export type CanvasEdge = {
  id: string;
  fromNode: string;
  fromSide?: Side;
  fromEnd?: EndShape;
  toNode: string;
  toSide?: Side;
  toEnd?: EndShape;
  color?: CanvasColor;
  label?: string;
  [key: string]: unknown;
};

export type Canvas = { nodes: CanvasNode[]; edges: CanvasEdge[]; [key: string]: unknown };

export const MAX_CANVAS_BYTES = 2 * 1024 * 1024;
const SIDES: readonly Side[] = ["top", "right", "bottom", "left"];

export function isCanvasPath(path: string): boolean {
  return /\.canvas$/i.test(path);
}

const num = (v: unknown, fallback: number) => (typeof v === "number" && Number.isFinite(v) ? v : fallback);

/**
 * The canvas in a file, or why it is not one. Nodes and edges it cannot use
 * (no id, an unknown type, an edge to a missing node) are left out of what is
 * drawn but kept in `skipped`, and written back untouched.
 */
export function parseCanvas(
  text: string,
): { ok: true; canvas: Canvas; skipped: { nodes: unknown[]; edges: unknown[] } } | { ok: false; error: string } {
  if (!text.trim()) return { ok: true, canvas: { nodes: [], edges: [] }, skipped: { nodes: [], edges: [] } };
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return { ok: false, error: "Not JSON" };
  }
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return { ok: false, error: "Not a canvas" };
  const r = raw as Record<string, unknown>;
  if (r.nodes !== undefined && !Array.isArray(r.nodes)) return { ok: false, error: "nodes is not a list" };
  if (r.edges !== undefined && !Array.isArray(r.edges)) return { ok: false, error: "edges is not a list" };
  const skipped = { nodes: [] as unknown[], edges: [] as unknown[] };
  const nodes: CanvasNode[] = [];
  const ids = new Set<string>();
  for (const n of (r.nodes as unknown[] | undefined) ?? []) {
    const o = n as Record<string, unknown>;
    const ok =
      o &&
      typeof o === "object" &&
      typeof o.id === "string" &&
      !ids.has(o.id) &&
      ((o.type === "text" && typeof o.text === "string") ||
        (o.type === "file" && typeof o.file === "string") ||
        (o.type === "link" && typeof o.url === "string") ||
        o.type === "group");
    if (!ok) {
      skipped.nodes.push(n);
      continue;
    }
    ids.add(o.id as string);
    nodes.push({
      ...o,
      x: num(o.x, 0),
      y: num(o.y, 0),
      width: Math.max(1, num(o.width, 250)),
      height: Math.max(1, num(o.height, 60)),
    } as CanvasNode);
  }
  const edges: CanvasEdge[] = [];
  for (const e of (r.edges as unknown[] | undefined) ?? []) {
    const o = e as Record<string, unknown>;
    if (!o || typeof o !== "object" || typeof o.id !== "string" || !ids.has(o.fromNode as string) || !ids.has(o.toNode as string)) {
      skipped.edges.push(e);
      continue;
    }
    edges.push(o as CanvasEdge);
  }
  return { ok: true, canvas: { ...r, nodes, edges }, skipped };
}

/** For the server: is this text a canvas this app may write? */
export function isValidCanvasText(text: string): boolean {
  return parseCanvas(text).ok;
}

/** The file's text, in Obsidian's layout (tab-indented), skipped items appended unchanged. */
export function serializeCanvas(canvas: Canvas, skipped: { nodes: unknown[]; edges: unknown[] } = { nodes: [], edges: [] }): string {
  const { nodes, edges, ...rest } = canvas;
  return JSON.stringify({ nodes: [...nodes, ...skipped.nodes], edges: [...edges, ...skipped.edges], ...rest }, null, "\t");
}

/** A new id, 16 hex digits like Obsidian's. */
export function canvasId(): string {
  let s = "";
  for (let i = 0; i < 16; i++) s += Math.floor(Math.random() * 16).toString(16);
  return s;
}

// ── Geometry ─────────────────────────────────────────────────────────────

export type Point = { x: number; y: number };
export type Rect = { x: number; y: number; width: number; height: number };

export function sidePoint(r: Rect, side: Side): Point {
  switch (side) {
    case "top":
      return { x: r.x + r.width / 2, y: r.y };
    case "bottom":
      return { x: r.x + r.width / 2, y: r.y + r.height };
    case "left":
      return { x: r.x, y: r.y + r.height / 2 };
    case "right":
      return { x: r.x + r.width, y: r.y + r.height / 2 };
  }
}

/** The side of `from` that faces `to` most directly. */
export function facingSide(from: Rect, to: Rect): Side {
  const fc = { x: from.x + from.width / 2, y: from.y + from.height / 2 };
  const tc = { x: to.x + to.width / 2, y: to.y + to.height / 2 };
  const dx = tc.x - fc.x;
  const dy = tc.y - fc.y;
  if (Math.abs(dx) * from.height > Math.abs(dy) * from.width) return dx >= 0 ? "right" : "left";
  return dy >= 0 ? "bottom" : "top";
}

const OUT: Record<Side, Point> = { top: { x: 0, y: -1 }, bottom: { x: 0, y: 1 }, left: { x: -1, y: 0 }, right: { x: 1, y: 0 } };

/** An edge's curve: cubic Bézier from side to side, leaving each straight out. */
export function edgePath(from: Rect, to: Rect, fromSide?: Side, toSide?: Side): { d: string; start: Point; end: Point; mid: Point; endDir: Point } {
  const fs = fromSide && SIDES.includes(fromSide) ? fromSide : facingSide(from, to);
  const ts = toSide && SIDES.includes(toSide) ? toSide : facingSide(to, from);
  const a = sidePoint(from, fs);
  const b = sidePoint(to, ts);
  const dist = Math.hypot(b.x - a.x, b.y - a.y);
  const k = Math.max(40, Math.min(200, dist / 2));
  const c1 = { x: a.x + OUT[fs].x * k, y: a.y + OUT[fs].y * k };
  const c2 = { x: b.x + OUT[ts].x * k, y: b.y + OUT[ts].y * k };
  // The curve's point at t = 0.5.
  const mid = {
    x: 0.125 * a.x + 0.375 * c1.x + 0.375 * c2.x + 0.125 * b.x,
    y: 0.125 * a.y + 0.375 * c1.y + 0.375 * c2.y + 0.125 * b.y,
  };
  return { d: `M ${a.x} ${a.y} C ${c1.x} ${c1.y}, ${c2.x} ${c2.y}, ${b.x} ${b.y}`, start: a, end: b, mid, endDir: { x: -OUT[ts].x, y: -OUT[ts].y } };
}

/** The box around every node, or null for an empty canvas. */
export function bounds(nodes: readonly Rect[]): Rect | null {
  if (!nodes.length) return null;
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (const n of nodes) {
    x0 = Math.min(x0, n.x);
    y0 = Math.min(y0, n.y);
    x1 = Math.max(x1, n.x + n.width);
    y1 = Math.max(y1, n.y + n.height);
  }
  return { x: x0, y: y0, width: x1 - x0, height: y1 - y0 };
}

/** The view (offset and scale) that fits `box` in a `w`×`h` viewport. */
export function fitView(box: Rect | null, w: number, h: number, pad = 60): { x: number; y: number; zoom: number } {
  if (!box) return { x: w / 2, y: h / 2, zoom: 1 };
  const zoom = Math.max(0.1, Math.min(1.5, Math.min((w - pad * 2) / box.width, (h - pad * 2) / box.height)));
  return { x: w / 2 - (box.x + box.width / 2) * zoom, y: h / 2 - (box.y + box.height / 2) * zoom, zoom };
}

/** Obsidian's six preset colours, and any `#rrggbb`. */
export function colorOf(c: CanvasColor | undefined): string | null {
  if (!c) return null;
  const presets: Record<string, string> = {
    "1": "#e93147",
    "2": "#ec7500",
    "3": "#e0ac00",
    "4": "#08b94e",
    "5": "#00bfbc",
    "6": "#a882ff",
  };
  if (presets[c]) return presets[c];
  return /^#[0-9a-f]{3,8}$/i.test(c) ? c : null;
}

/** Snap to Obsidian's 20px grid. */
export function snap(v: number, grid = 20): number {
  return Math.round(v / grid) * grid;
}

/** Nodes inside a group (fully within its box), which move with it. */
export function groupMembers(group: Rect & { id: string }, nodes: readonly (Rect & { id: string })[]): string[] {
  return nodes
    .filter(
      (n) =>
        n.id !== group.id &&
        n.x >= group.x &&
        n.y >= group.y &&
        n.x + n.width <= group.x + group.width &&
        n.y + n.height <= group.y + group.height,
    )
    .map((n) => n.id);
}
