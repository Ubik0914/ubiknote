"use client";

// The graph itself: a force layout (d3-force) drawn on a canvas.
//
// A canvas rather than SVG because a workspace is easily a couple of thousand
// notes, and that many DOM nodes moving every frame is what makes a graph view
// stutter. The simulation runs off React: state lives in refs, and a single
// animation frame loop redraws only when something moved — the layout
// settling, a drag, a pan, the pointer finding a node.
//
// What it does with a pointer:
//  - Rest on a node: it and its neighbours stay lit and labelled, the rest dim.
//  - Click a node: open the note (`onOpen`).
//  - Drag a node: pull it, the layout follows; it is let go on release.
//  - Drag the background: pan. Wheel, or two fingers: zoom about that point.

import {
  forceCollide,
  forceLink,
  forceManyBody,
  forceSimulation,
  forceX,
  forceY,
  type Simulation,
  type SimulationLinkDatum,
  type SimulationNodeDatum,
} from "d3-force";
import { forwardRef, useEffect, useImperativeHandle, useRef } from "react";

import type { Graph, GraphNode } from "@/lib/workspace/graph-data";

type SimNode = GraphNode & SimulationNodeDatum & { r: number };
type SimLink = SimulationLinkDatum<SimNode> & { source: SimNode | string; target: SimNode | string };

export type GraphCanvasHandle = {
  zoomBy: (factor: number) => void;
  fit: () => void;
};

type View = { k: number; x: number; y: number };

const MIN_K = 0.05;
const MAX_K = 4;
/** Below this zoom only the busiest notes are labelled. */
const LABEL_ALL_K = 1.1;
/** Movement past this before release makes a press a drag, not a click. */
const CLICK_SLOP_PX = 4;

/** Bigger with more links, up to a cap — a hub linked from every note is a big dot, not a wall. */
const radiusFor = (degree: number) => 3 + Math.min(Math.sqrt(degree) * 1.6, 13);

function cssVar(name: string): string {
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim();
}

export const GraphCanvas = forwardRef<
  GraphCanvasHandle,
  {
    graph: Graph;
    /** Each node's fill, null for the theme's neutral; a ghost is an outline instead. */
    colorFor: (node: GraphNode) => string | null;
    /** Lowercased text a node's title or path must contain to stay lit; "" lights all. */
    filter: string;
    onOpen: (node: GraphNode) => void;
    /** Accessible description of what is drawn. */
    label: string;
  }
>(function GraphCanvas({ graph, colorFor, filter, onOpen, label }, ref) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const sim = useRef<Simulation<SimNode, SimLink> | null>(null);
  const nodes = useRef<SimNode[]>([]);
  /** The same nodes, busiest first: the order labels claim their space in. */
  const byDegree = useRef<SimNode[]>([]);
  const links = useRef<SimLink[]>([]);
  const neighbours = useRef(new Map<string, Set<string>>());
  const view = useRef<View>({ k: 1, x: 0, y: 0 });
  const size = useRef({ w: 0, h: 0, dpr: 1 });
  const hover = useRef<SimNode | null>(null);
  const dirty = useRef(true);
  const fitted = useRef(false);
  // The latest props, for the event handlers and the draw loop, which are set
  // up once.
  const props = useRef({ colorFor, filter, onOpen });
  useEffect(() => {
    props.current = { colorFor, filter, onOpen };
    dirty.current = true;
  });

  const fit = () => {
    const { w, h } = size.current;
    const list = nodes.current;
    if (list.length === 0 || w === 0) return;
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (const n of list) {
      minX = Math.min(minX, (n.x ?? 0) - n.r);
      maxX = Math.max(maxX, (n.x ?? 0) + n.r);
      minY = Math.min(minY, (n.y ?? 0) - n.r);
      maxY = Math.max(maxY, (n.y ?? 0) + n.r);
    }
    const pad = 48;
    const k = Math.min(MAX_K, Math.max(MIN_K, Math.min((w - pad * 2) / (maxX - minX || 1), (h - pad * 2) / (maxY - minY || 1), 1.6)));
    view.current = { k, x: w / 2 - ((minX + maxX) / 2) * k, y: h / 2 - ((minY + maxY) / 2) * k };
    dirty.current = true;
  };

  const zoomAt = (sx: number, sy: number, factor: number) => {
    const v = view.current;
    const k = Math.min(MAX_K, Math.max(MIN_K, v.k * factor));
    view.current = { k, x: sx - (sx - v.x) * (k / v.k), y: sy - (sy - v.y) * (k / v.k) };
    dirty.current = true;
  };

  useImperativeHandle(ref, () => ({
    zoomBy: (factor) => zoomAt(size.current.w / 2, size.current.h / 2, factor),
    fit,
  }));

  // ── The layout: rebuilt when the graph changes, keeping where nodes were ──
  useEffect(() => {
    const previous = new Map(nodes.current.map((n) => [n.id, n]));
    const next: SimNode[] = graph.nodes.map((n) => {
      const was = previous.get(n.id);
      return { ...n, r: radiusFor(n.degree), x: was?.x, y: was?.y, vx: was?.vx, vy: was?.vy };
    });
    const nextLinks: SimLink[] = graph.links.map((l) => ({ source: l.source, target: l.target }));
    const adj = new Map<string, Set<string>>();
    for (const l of graph.links) {
      if (!adj.has(l.source)) adj.set(l.source, new Set());
      if (!adj.has(l.target)) adj.set(l.target, new Set());
      adj.get(l.source)!.add(l.target);
      adj.get(l.target)!.add(l.source);
    }
    nodes.current = next;
    byDegree.current = [...next].sort((a, b) => b.degree - a.degree);
    links.current = nextLinks;
    neighbours.current = adj;
    hover.current = null;

    sim.current?.stop();
    const s = forceSimulation<SimNode, SimLink>(next)
      .force(
        "link",
        forceLink<SimNode, SimLink>(nextLinks)
          .id((d) => d.id)
          .distance(44)
          .strength(0.45),
      )
      .force("charge", forceManyBody<SimNode>().strength(-80).distanceMax(360).theta(0.9))
      // A pull to the middle, per axis, so separate clusters stay in sight —
      // and a firmer one for a note with no links, which has nothing else
      // holding it and would otherwise be pushed out into a far ring.
      .force("x", forceX<SimNode>(0).strength((d) => (d.degree === 0 ? 0.14 : 0.05)))
      .force("y", forceY<SimNode>(0).strength((d) => (d.degree === 0 ? 0.14 : 0.05)))
      .force("collide", forceCollide<SimNode>((d) => d.r + 3))
      .alphaDecay(0.035)
      .stop();
    const fresh = previous.size === 0;
    if (fresh) {
      // A head start before the first frame, so the graph opens roughly in
      // place rather than exploding out of one point; the rest animates.
      const ticks = Math.min(120, Math.ceil(30000 / Math.max(1, next.length)));
      for (let i = 0; i < ticks; i++) s.tick();
    } else {
      s.alpha(0.5);
    }
    s.on("tick", () => {
      dirty.current = true;
    });
    s.restart();
    sim.current = s;
    if (fresh || !fitted.current) {
      fitted.current = size.current.w > 0;
      fit();
    }
    dirty.current = true;
    return () => {
      s.stop();
    };
  }, [graph]);

  // ── Size, drawing, theme ──────────────────────────────────────────────────
  useEffect(() => {
    const wrap = wrapRef.current;
    const canvas = canvasRef.current;
    if (!wrap || !canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const resize = () => {
      const r = wrap.getBoundingClientRect();
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const first = size.current.w === 0;
      size.current = { w: r.width, h: r.height, dpr };
      canvas.width = Math.round(r.width * dpr);
      canvas.height = Math.round(r.height * dpr);
      canvas.style.width = `${r.width}px`;
      canvas.style.height = `${r.height}px`;
      if (first || !fitted.current) {
        fitted.current = r.width > 0;
        fit();
      }
      dirty.current = true;
    };
    const ro = new ResizeObserver(resize);
    ro.observe(wrap);
    resize();

    const themeObserver = new MutationObserver(() => {
      dirty.current = true;
    });
    themeObserver.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });

    let frame = 0;
    const draw = () => {
      frame = requestAnimationFrame(draw);
      if (!dirty.current) return;
      dirty.current = false;
      const { w, h, dpr } = size.current;
      const v = view.current;
      const { colorFor: color, filter } = props.current;
      const ink = cssVar("--wsd-ink") || "#333";
      const line = cssVar("--wsd-line-strong") || "#999";
      const neutral = cssVar("--wsd-ink-muted") || "#888";
      const ground = getComputedStyle(document.body).backgroundColor || "#fff";
      const lit = hover.current
        ? new Set([hover.current.id, ...(neighbours.current.get(hover.current.id) ?? [])])
        : null;
      const matches = (n: SimNode) =>
        !filter || n.title.toLowerCase().includes(filter) || n.id.toLowerCase().includes(filter);

      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, w, h);
      ctx.save();
      ctx.translate(v.x, v.y);
      ctx.scale(v.k, v.k);

      // Links under nodes.
      ctx.lineWidth = Math.max(0.6, 1 / v.k);
      ctx.strokeStyle = line;
      for (const l of links.current) {
        const a = l.source as SimNode;
        const b = l.target as SimNode;
        if (a.x === undefined || b.x === undefined) continue;
        const on = lit ? lit.has(a.id) && lit.has(b.id) && (a === hover.current || b === hover.current) : matches(a) && matches(b);
        ctx.globalAlpha = lit ? (on ? 0.9 : 0.05) : filter ? (on ? 0.55 : 0.05) : 0.45;
        ctx.beginPath();
        ctx.moveTo(a.x, a.y!);
        ctx.lineTo(b.x, b.y!);
        ctx.stroke();
      }

      for (const n of nodes.current) {
        if (n.x === undefined) continue;
        const on = lit ? lit.has(n.id) : matches(n);
        ctx.globalAlpha = on ? 1 : lit ? 0.12 : 0.15;
        ctx.beginPath();
        ctx.arc(n.x, n.y!, n.r, 0, Math.PI * 2);
        if (n.ghost) {
          ctx.lineWidth = Math.max(1, 1.4 / v.k);
          ctx.strokeStyle = line;
          ctx.stroke();
        } else {
          ctx.fillStyle = color(n) ?? neutral;
          ctx.fill();
        }
        if (n === hover.current) {
          ctx.lineWidth = Math.max(1.5, 2 / v.k);
          ctx.strokeStyle = ink;
          ctx.stroke();
        }
      }
      ctx.restore();

      // Labels in screen space, so they stay sharp at every zoom — busiest
      // note first, and one that would sit on a label already drawn is left
      // out, so a dense patch reads as its main notes rather than a smear.
      ctx.globalAlpha = 1;
      ctx.font = "500 12px ui-sans-serif, system-ui, sans-serif";
      ctx.textAlign = "center";
      ctx.textBaseline = "top";
      ctx.lineJoin = "round";
      const CELL = 64;
      const taken = new Map<number, { x0: number; y0: number; x1: number; y1: number }[]>();
      const claim = (x0: number, y0: number, x1: number, y1: number) => {
        const cells: number[] = [];
        for (let cx = Math.floor(x0 / CELL); cx <= Math.floor(x1 / CELL); cx++) {
          for (let cy = Math.floor(y0 / CELL); cy <= Math.floor(y1 / CELL); cy++) {
            const key = cx * 100003 + cy;
            for (const r of taken.get(key) ?? []) {
              if (x0 < r.x1 && x1 > r.x0 && y0 < r.y1 && y1 > r.y0) return false;
            }
            cells.push(key);
          }
        }
        const rect = { x0, y0, x1, y1 };
        for (const key of cells) {
          const list = taken.get(key);
          if (list) list.push(rect);
          else taken.set(key, [rect]);
        }
        return true;
      };
      for (const n of byDegree.current) {
        if (n.x === undefined) continue;
        const show = lit
          ? lit.has(n.id)
          : filter
            ? matches(n) && (v.k >= 0.5 || n.degree >= 3)
            : v.k >= LABEL_ALL_K || (v.k >= 0.55 && n.degree >= 6) || (v.k >= 0.3 && n.degree >= 15);
        if (!show) continue;
        const sx = v.x + n.x * v.k;
        const sy = v.y + (n.y! + n.r) * v.k + 4;
        if (sx < -100 || sx > w + 100 || sy < -20 || sy > h + 20) continue;
        const text = n.title.length > 32 ? `${n.title.slice(0, 31)}…` : n.title;
        const half = ctx.measureText(text).width / 2 + 3;
        // The lit note and its neighbours always get theirs.
        if (!claim(sx - half, sy - 1, sx + half, sy + 15) && !(lit && lit.has(n.id))) continue;
        ctx.globalAlpha = lit && !lit.has(n.id) ? 0.2 : 1;
        ctx.lineWidth = 3;
        ctx.strokeStyle = ground;
        ctx.strokeText(text, sx, sy);
        ctx.fillStyle = n.ghost ? line : ink;
        ctx.fillText(text, sx, sy);
      }
      ctx.globalAlpha = 1;
    };
    frame = requestAnimationFrame(draw);
    return () => {
      cancelAnimationFrame(frame);
      ro.disconnect();
      themeObserver.disconnect();
    };
    // Set up once; everything it reads is a ref.
  }, []);

  // ── Pointer: hover, click, drag a node, pan, zoom ─────────────────────────
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const toWorld = (sx: number, sy: number) => {
      const v = view.current;
      return { x: (sx - v.x) / v.k, y: (sy - v.y) / v.k };
    };
    const local = (e: { clientX: number; clientY: number }) => {
      const r = canvas.getBoundingClientRect();
      return { sx: e.clientX - r.left, sy: e.clientY - r.top };
    };
    const nodeAt = (sx: number, sy: number) => {
      const s = sim.current;
      if (!s) return null;
      const { x, y } = toWorld(sx, sy);
      const found = s.find(x, y, 24 / view.current.k + 6);
      if (!found || found.x === undefined) return null;
      const dist = Math.hypot(found.x - x, found.y! - y);
      return dist <= found.r + 6 / view.current.k ? found : null;
    };

    const pointers = new Map<number, { sx: number; sy: number }>();
    let drag: { node: SimNode; startX: number; startY: number; moved: boolean } | null = null;
    let pan: { sx: number; sy: number; x: number; y: number; moved: boolean } | null = null;
    let pinch: { dist: number; k: number } | null = null;

    const onDown = (e: PointerEvent) => {
      const p = local(e);
      pointers.set(e.pointerId, p);
      canvas.setPointerCapture(e.pointerId);
      if (pointers.size === 2) {
        // A second finger turns whatever the first was doing into a pinch.
        if (drag) {
          drag.node.fx = drag.node.fy = null;
          drag = null;
        }
        pan = null;
        const [a, b] = [...pointers.values()];
        pinch = { dist: Math.hypot(a.sx - b.sx, a.sy - b.sy), k: view.current.k };
        return;
      }
      const node = nodeAt(p.sx, p.sy);
      if (node) {
        drag = { node, startX: p.sx, startY: p.sy, moved: false };
        node.fx = node.x;
        node.fy = node.y;
      } else {
        pan = { sx: p.sx, sy: p.sy, x: view.current.x, y: view.current.y, moved: false };
        canvas.style.cursor = "grabbing";
      }
    };

    const onMove = (e: PointerEvent) => {
      const p = local(e);
      if (pointers.has(e.pointerId)) pointers.set(e.pointerId, p);
      if (pinch && pointers.size === 2) {
        const [a, b] = [...pointers.values()];
        const dist = Math.hypot(a.sx - b.sx, a.sy - b.sy);
        const mid = { sx: (a.sx + b.sx) / 2, sy: (a.sy + b.sy) / 2 };
        zoomAt(mid.sx, mid.sy, (pinch.k * (dist / pinch.dist)) / view.current.k);
        return;
      }
      if (drag) {
        if (!drag.moved && Math.hypot(p.sx - drag.startX, p.sy - drag.startY) > CLICK_SLOP_PX) {
          drag.moved = true;
          sim.current?.alphaTarget(0.25).restart();
        }
        if (drag.moved) {
          const w = toWorld(p.sx, p.sy);
          drag.node.fx = w.x;
          drag.node.fy = w.y;
        }
        return;
      }
      if (pan) {
        if (Math.hypot(p.sx - pan.sx, p.sy - pan.sy) > CLICK_SLOP_PX) pan.moved = true;
        view.current = { ...view.current, x: pan.x + (p.sx - pan.sx), y: pan.y + (p.sy - pan.sy) };
        dirty.current = true;
        return;
      }
      if (e.pointerType === "touch") return;
      const node = nodeAt(p.sx, p.sy);
      if (node !== hover.current) {
        hover.current = node;
        canvas.style.cursor = node ? "pointer" : "grab";
        dirty.current = true;
      }
    };

    const onUp = (e: PointerEvent) => {
      pointers.delete(e.pointerId);
      if (pinch) {
        if (pointers.size < 2) pinch = null;
        return;
      }
      if (drag) {
        const { node, moved } = drag;
        node.fx = node.fy = null;
        sim.current?.alphaTarget(0);
        drag = null;
        if (!moved && e.type === "pointerup") props.current.onOpen(node);
      }
      if (pan) {
        pan = null;
        canvas.style.cursor = hover.current ? "pointer" : "grab";
      }
    };

    const onLeave = () => {
      if (hover.current && !drag) {
        hover.current = null;
        dirty.current = true;
      }
    };

    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const p = local(e);
      // Trackpad pinches arrive as ctrl+wheel with small deltas.
      const speed = e.ctrlKey ? 0.01 : 0.0015;
      zoomAt(p.sx, p.sy, Math.exp(-e.deltaY * speed));
    };

    canvas.style.cursor = "grab";
    canvas.addEventListener("pointerdown", onDown);
    canvas.addEventListener("pointermove", onMove);
    canvas.addEventListener("pointerup", onUp);
    canvas.addEventListener("pointercancel", onUp);
    canvas.addEventListener("pointerleave", onLeave);
    canvas.addEventListener("wheel", onWheel, { passive: false });
    return () => {
      canvas.removeEventListener("pointerdown", onDown);
      canvas.removeEventListener("pointermove", onMove);
      canvas.removeEventListener("pointerup", onUp);
      canvas.removeEventListener("pointercancel", onUp);
      canvas.removeEventListener("pointerleave", onLeave);
      canvas.removeEventListener("wheel", onWheel);
    };
    // Set up once; everything it reads is a ref.
  }, []);

  return (
    <div ref={wrapRef} className="absolute inset-0 touch-none select-none">
      <canvas ref={canvasRef} role="img" aria-label={label} className="block" />
    </div>
  );
});
