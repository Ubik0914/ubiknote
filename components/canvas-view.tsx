"use client";

// A `.canvas` file (JSON Canvas, #870) as a board of cards: text, notes,
// links and groups placed on a plane and joined by lines — the format
// Obsidian's Canvas writes, so a canvas made there opens here and back.
//
// Pan by dragging the background (or scrolling), zoom with ⌘/Ctrl + scroll or
// a pinch. Drag a card to move it, its corner to resize it, a dot on its edge
// to another card to join them. Double-click the background for a text card.
// Every change is saved on its own a moment later, as the whole file; the
// geometry and file format are lib/canvas/json-canvas.ts.

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState, type PointerEvent as RPointerEvent, type ReactNode } from "react";

import { useT } from "@/components/i18n";
import { MarkdownView } from "@/components/markdown-view";
import { useToast } from "@/components/toast";
import {
  bounds,
  canvasId,
  colorOf,
  edgePath,
  fitView,
  groupMembers,
  parseCanvas,
  serializeCanvas,
  snap,
  type Canvas,
  type CanvasEdge,
  type CanvasNode,
  type Side,
} from "@/lib/canvas/json-canvas";
import { transformWikiSyntax } from "@/lib/markdown/transform";
import { backendFor } from "@/lib/workspace/backend";
import { baseName, isImage } from "@/lib/workspace/path";
import { noteHref } from "@/lib/workspace/workspace-ref";
import { FileIcon, TrashIcon } from "@/components/file-tree-icons";
import { FitViewIcon, GroupFrameIcon, TextCardIcon } from "@/components/ui-glyphs";
import { LinkIcon } from "@/components/workspace-icons";

type View = { x: number; y: number; zoom: number };
type Drag =
  | { kind: "pan"; startX: number; startY: number; view: View }
  | { kind: "move"; ids: string[]; startX: number; startY: number; origin: Map<string, { x: number; y: number }>; moved: boolean }
  | { kind: "resize"; id: string; startX: number; startY: number; w: number; h: number }
  | { kind: "connect"; from: string; side: Side; x: number; y: number };

const SIDES: Side[] = ["top", "right", "bottom", "left"];
const MIN_W = 80;
const MIN_H = 40;
const SAVE_DELAY_MS = 800;
const HISTORY = 100;

function nearestSide(n: CanvasNode, x: number, y: number): Side {
  const d = { top: Math.abs(y - n.y), bottom: Math.abs(y - (n.y + n.height)), left: Math.abs(x - n.x), right: Math.abs(x - (n.x + n.width)) };
  return (Object.entries(d).sort((a, b) => a[1] - b[1])[0][0] as Side) ?? "left";
}

function sideDot(n: CanvasNode, s: Side): { left: number; top: number } {
  switch (s) {
    case "top":
      return { left: n.width / 2, top: 0 };
    case "bottom":
      return { left: n.width / 2, top: n.height };
    case "left":
      return { left: 0, top: n.height / 2 };
    case "right":
      return { left: n.width, top: n.height / 2 };
  }
}

export function CanvasView({
  owner,
  repo,
  branch,
  path,
  initialText,
  initialSha,
  allPaths,
  readOnly,
}: {
  owner: string;
  repo: string;
  branch: string;
  path: string;
  initialText: string;
  initialSha?: string;
  allPaths: string[];
  readOnly: boolean;
}) {
  const t = useT();
  const toast = useToast();
  const parsed = useMemo(() => parseCanvas(initialText), [initialText]);
  const [canvas, setCanvas] = useState<Canvas>(() => (parsed.ok ? parsed.canvas : { nodes: [], edges: [] }));
  const skipped = useRef(parsed.ok ? parsed.skipped : { nodes: [], edges: [] });
  const sha = useRef(initialSha);
  const [view, setView] = useState<View>({ x: 0, y: 0, zoom: 1 });
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [selectedEdge, setSelectedEdge] = useState<string | null>(null);
  const [editing, setEditing] = useState<string | null>(null);
  const [drag, setDrag] = useState<Drag | null>(null);
  const [saveState, setSaveState] = useState<"saved" | "pending" | "saving" | "error">("saved");
  const [picker, setPicker] = useState<null | "note" | "link">(null);
  // A group's or a line's label being typed.
  const [labeling, setLabeling] = useState<{ kind: "group" | "edge"; id: string; value: string } | null>(null);
  const boxRef = useRef<HTMLDivElement>(null);
  const past = useRef<Canvas[]>([]);
  const future = useRef<Canvas[]>([]);
  const writable = !readOnly && parsed.ok;

  // Fit the canvas on first draw.
  const fitted = useRef(false);
  const fit = useCallback(() => {
    const el = boxRef.current;
    if (!el) return;
    setView(fitView(bounds(canvas.nodes), el.clientWidth, el.clientHeight));
  }, [canvas.nodes]);
  useEffect(() => {
    if (fitted.current) return;
    fitted.current = true;
    fit();
  }, [fit]);

  // ── Changes, history and saving ────────────────────────────────────────
  const saveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const latest = useRef(canvas);
  const save = useCallback(async () => {
    setSaveState("saving");
    const content = serializeCanvas(latest.current, skipped.current);
    try {
      const res = await backendFor(owner, repo).updateNote({
        owner,
        repo,
        branch,
        path,
        content,
        message: t("canvas.commit", { name: baseName(path) }),
        expectedSha: sha.current,
      });
      if (res.sha) sha.current = res.sha;
      // Saved, unless more changed while it was on its way (its own save follows).
      setSaveState(serializeCanvas(latest.current, skipped.current) === content ? "saved" : "pending");
    } catch (e) {
      setSaveState("error");
      const status = (e as { status?: number } | null)?.status;
      toast?.toast("error", status === 409 ? t("canvas.conflict") : e instanceof Error ? e.message : t("canvas.saveFailed"));
    }
  }, [owner, repo, branch, path, t, toast]);

  const commit = useCallback(
    (next: Canvas, record = true) => {
      if (!writable) return;
      if (record) {
        past.current = [...past.current.slice(-HISTORY + 1), latest.current];
        future.current = [];
      }
      latest.current = next;
      setCanvas(next);
      setSaveState("pending");
      if (saveTimer.current) clearTimeout(saveTimer.current);
      saveTimer.current = setTimeout(() => void save(), SAVE_DELAY_MS);
    },
    [writable, save],
  );

  // Leave nothing unsaved behind.
  useEffect(
    () => () => {
      if (saveTimer.current) {
        clearTimeout(saveTimer.current);
        void save();
      }
    },
    [save],
  );

  const undo = useCallback(() => {
    const prev = past.current.pop();
    if (!prev) return;
    future.current.push(latest.current);
    commit(prev, false);
  }, [commit]);
  const redo = useCallback(() => {
    const next = future.current.pop();
    if (!next) return;
    past.current.push(latest.current);
    commit(next, false);
  }, [commit]);

  const updateNodes = useCallback(
    (fn: (n: CanvasNode) => CanvasNode, record = true) => commit({ ...latest.current, nodes: latest.current.nodes.map(fn) }, record),
    [commit],
  );

  const finishLabel = useCallback(
    (l: { kind: "group" | "edge"; id: string }, value: string | null) => {
      setLabeling(null);
      if (value === null) return;
      const label = value.trim() || undefined;
      if (l.kind === "group") updateNodes((x) => (x.id === l.id ? { ...x, label } : x));
      else commit({ ...latest.current, edges: latest.current.edges.map((x) => (x.id === l.id ? { ...x, label } : x)) });
    },
    [updateNodes, commit],
  );

  // ── Coordinates ────────────────────────────────────────────────────────
  const toWorld = useCallback(
    (clientX: number, clientY: number) => {
      const r = boxRef.current!.getBoundingClientRect();
      return { x: (clientX - r.left - view.x) / view.zoom, y: (clientY - r.top - view.y) / view.zoom };
    },
    [view],
  );

  const zoomAt = useCallback((clientX: number, clientY: number, factor: number) => {
    const r = boxRef.current!.getBoundingClientRect();
    setView((v) => {
      const zoom = Math.max(0.1, Math.min(3, v.zoom * factor));
      const px = clientX - r.left;
      const py = clientY - r.top;
      return { zoom, x: px - ((px - v.x) * zoom) / v.zoom, y: py - ((py - v.y) * zoom) / v.zoom };
    });
  }, []);

  // Wheel: scroll pans, ⌘/Ctrl + scroll (and a trackpad pinch) zooms.
  useEffect(() => {
    const el = boxRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      if ((e.target as Element).closest("[data-scroll]") && !(e.ctrlKey || e.metaKey)) return;
      e.preventDefault();
      if (e.ctrlKey || e.metaKey) zoomAt(e.clientX, e.clientY, Math.exp(-e.deltaY * 0.01));
      else setView((v) => ({ ...v, x: v.x - e.deltaX, y: v.y - e.deltaY }));
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, [zoomAt]);

  // Two fingers on the background: pinch to zoom.
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const pinch = useRef<{ dist: number } | null>(null);

  // ── Pointer handling ───────────────────────────────────────────────────
  const onBackgroundDown = (e: RPointerEvent) => {
    if (e.button !== 0 && e.pointerType === "mouse") return;
    if ((e.target as Element).closest("a, button, textarea, input")) return;
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointers.current.size === 2) {
      const [a, b] = [...pointers.current.values()];
      pinch.current = { dist: Math.hypot(a.x - b.x, a.y - b.y) };
      setDrag(null);
      return;
    }
    (e.currentTarget as Element).setPointerCapture(e.pointerId);
    setSelected(new Set());
    setSelectedEdge(null);
    setEditing(null);
    setDrag({ kind: "pan", startX: e.clientX, startY: e.clientY, view });
  };

  const onNodeDown = (e: RPointerEvent, n: CanvasNode) => {
    // Links, buttons and the text being edited keep the pointer.
    if ((e.target as Element).closest("a, button, textarea, input, [data-handle]") || editing === n.id) {
      e.stopPropagation();
      return;
    }
    e.stopPropagation();
    if (e.button !== 0 && e.pointerType === "mouse") return;
    const sel = e.shiftKey ? new Set(selected).add(n.id) : selected.has(n.id) ? selected : new Set([n.id]);
    setSelected(sel);
    setSelectedEdge(null);
    if (!writable) return;
    (e.currentTarget as Element).setPointerCapture(e.pointerId);
    // A group carries what is inside it.
    const ids = new Set(sel);
    for (const id of sel) {
      const g = latest.current.nodes.find((x) => x.id === id);
      if (g?.type === "group") for (const m of groupMembers(g, latest.current.nodes)) ids.add(m);
    }
    const origin = new Map(latest.current.nodes.filter((x) => ids.has(x.id)).map((x) => [x.id, { x: x.x, y: x.y }]));
    setDrag({ kind: "move", ids: [...ids], startX: e.clientX, startY: e.clientY, origin, moved: false });
  };

  const onPointerMove = (e: RPointerEvent) => {
    if (pointers.current.has(e.pointerId)) pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pinch.current && pointers.current.size === 2) {
      const [a, b] = [...pointers.current.values()];
      const dist = Math.hypot(a.x - b.x, a.y - b.y);
      zoomAt((a.x + b.x) / 2, (a.y + b.y) / 2, dist / pinch.current.dist);
      pinch.current = { dist };
      return;
    }
    if (!drag) return;
    if (drag.kind === "pan") {
      setView({ ...drag.view, x: drag.view.x + e.clientX - drag.startX, y: drag.view.y + e.clientY - drag.startY });
    } else if (drag.kind === "move") {
      const dx = (e.clientX - drag.startX) / view.zoom;
      const dy = (e.clientY - drag.startY) / view.zoom;
      if (!drag.moved && Math.hypot(dx, dy) < 3) return;
      if (!drag.moved) {
        past.current = [...past.current.slice(-HISTORY + 1), latest.current];
        future.current = [];
        setDrag({ ...drag, moved: true });
      }
      const next = { ...latest.current, nodes: latest.current.nodes.map((n) => {
        const o = drag.origin.get(n.id);
        return o ? { ...n, x: o.x + dx, y: o.y + dy } : n;
      }) };
      latest.current = next;
      setCanvas(next);
    } else if (drag.kind === "resize") {
      const w = Math.max(MIN_W, drag.w + (e.clientX - drag.startX) / view.zoom);
      const h = Math.max(MIN_H, drag.h + (e.clientY - drag.startY) / view.zoom);
      const next = { ...latest.current, nodes: latest.current.nodes.map((n) => (n.id === drag.id ? { ...n, width: w, height: h } : n)) };
      latest.current = next;
      setCanvas(next);
    } else if (drag.kind === "connect") {
      const p = toWorld(e.clientX, e.clientY);
      setDrag({ ...drag, x: p.x, y: p.y });
    }
  };

  const onPointerUp = (e: RPointerEvent) => {
    pointers.current.delete(e.pointerId);
    if (pointers.current.size < 2) pinch.current = null;
    if (!drag) return;
    if (drag.kind === "move" && drag.moved) {
      // Settle on Obsidian's grid, and save.
      commit({ ...latest.current, nodes: latest.current.nodes.map((n) => (drag.origin.has(n.id) ? { ...n, x: snap(n.x), y: snap(n.y) } : n)) }, false);
    } else if (drag.kind === "resize") {
      commit({ ...latest.current, nodes: latest.current.nodes.map((n) => (n.id === drag.id ? { ...n, width: snap(n.width), height: snap(n.height) } : n)) }, false);
    } else if (drag.kind === "connect") {
      const p = toWorld(e.clientX, e.clientY);
      const target = [...latest.current.nodes].reverse().find((n) => n.id !== drag.from && n.type !== "group" && p.x >= n.x && p.x <= n.x + n.width && p.y >= n.y && p.y <= n.y + n.height)
        ?? [...latest.current.nodes].reverse().find((n) => n.id !== drag.from && p.x >= n.x && p.x <= n.x + n.width && p.y >= n.y && p.y <= n.y + n.height);
      if (target) {
        const edge: CanvasEdge = { id: canvasId(), fromNode: drag.from, fromSide: drag.side, toNode: target.id, toSide: nearestSide(target, p.x, p.y), toEnd: "arrow" };
        commit({ ...latest.current, edges: [...latest.current.edges, edge] });
        setSelectedEdge(edge.id);
      }
    }
    setDrag(null);
  };

  // ── Adding and removing ────────────────────────────────────────────────
  const centre = () => {
    const el = boxRef.current!;
    return { x: (el.clientWidth / 2 - view.x) / view.zoom, y: (el.clientHeight / 2 - view.y) / view.zoom };
  };
  const addNode = (node: { type: CanvasNode["type"]; width: number; height: number; x?: number; y?: number; [key: string]: unknown }) => {
    const c = centre();
    const n = { id: canvasId(), ...node, x: snap(node.x ?? c.x - node.width / 2), y: snap(node.y ?? c.y - node.height / 2) } as CanvasNode;
    commit({ ...latest.current, nodes: node.type === "group" ? [n, ...latest.current.nodes] : [...latest.current.nodes, n] });
    setSelected(new Set([n.id]));
    return n;
  };
  const removeSelected = useCallback(() => {
    if (selectedEdge) {
      commit({ ...latest.current, edges: latest.current.edges.filter((e) => e.id !== selectedEdge) });
      setSelectedEdge(null);
      return;
    }
    if (!selected.size) return;
    commit({
      ...latest.current,
      nodes: latest.current.nodes.filter((n) => !selected.has(n.id)),
      edges: latest.current.edges.filter((e) => !selected.has(e.fromNode) && !selected.has(e.toNode)),
    });
    setSelected(new Set());
  }, [selected, selectedEdge, commit]);

  const setColor = (color: string | undefined) => {
    if (selectedEdge) {
      commit({ ...latest.current, edges: latest.current.edges.map((e) => (e.id === selectedEdge ? withColor(e, color) : e)) });
    } else {
      updateNodes((n) => (selected.has(n.id) ? withColor(n, color) : n));
    }
  };

  // Keyboard: delete, undo / redo, escape.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as Element | null;
      if (target?.closest("input, textarea, [contenteditable='true']")) return;
      if (!boxRef.current?.contains(document.activeElement) && document.activeElement !== document.body) return;
      if (!writable) return;
      const mod = e.metaKey || e.ctrlKey;
      if ((e.key === "Delete" || e.key === "Backspace") && (selected.size || selectedEdge)) {
        e.preventDefault();
        removeSelected();
      } else if (mod && e.key.toLowerCase() === "z") {
        e.preventDefault();
        if (e.shiftKey) redo();
        else undo();
      } else if (mod && e.key.toLowerCase() === "y") {
        e.preventDefault();
        redo();
      } else if (e.key === "Escape") {
        setSelected(new Set());
        setSelectedEdge(null);
        setEditing(null);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [writable, selected, selectedEdge, removeSelected, undo, redo]);

  // ── Drawing ────────────────────────────────────────────────────────────
  const byId = useMemo(() => new Map(canvas.nodes.map((n) => [n.id, n])), [canvas.nodes]);
  const labelAt = useMemo(() => {
    if (!labeling) return null;
    if (labeling.kind === "group") {
      const g = byId.get(labeling.id);
      return g ? { x: g.x, y: g.y - 34 } : null;
    }
    const e = canvas.edges.find((x) => x.id === labeling.id);
    const a = e && byId.get(e.fromNode);
    const b = e && byId.get(e.toNode);
    if (!e || !a || !b) return null;
    const m = edgePath(a, b, e.fromSide, e.toSide).mid;
    return { x: m.x - 90, y: m.y - 16 };
  }, [labeling, byId, canvas.edges]);
  const groups = canvas.nodes.filter((n) => n.type === "group");
  const cards = canvas.nodes.filter((n) => n.type !== "group");
  const mdPaths = useMemo(() => allPaths.filter((p) => /\.md$/i.test(p)), [allPaths]);
  const selectedColorable = selected.size > 0 || !!selectedEdge;

  if (!parsed.ok) {
    return (
      <div className="flex flex-1 flex-col items-center justify-center gap-2 p-8 text-center">
        <p className="text-sm font-medium text-ink">{t("canvas.unreadable")}</p>
        <p className="text-xs text-ink-muted">{parsed.error}</p>
      </div>
    );
  }

  const renderNode = (n: CanvasNode): ReactNode => {
    const color = colorOf(n.color);
    const isSel = selected.has(n.id);
    const common = {
      "data-node": n.id,
      onPointerDown: (e: RPointerEvent) => onNodeDown(e, n),
      onDoubleClick: (e: React.MouseEvent) => {
        e.stopPropagation();
        if (writable && n.type === "text") setEditing(n.id);
        if (writable && n.type === "group") setLabeling({ kind: "group", id: n.id, value: n.label ?? "" });
      },
      style: {
        left: n.x,
        top: n.y,
        width: n.width,
        height: n.height,
        ...(color ? { ["--card" as string]: color } : {}),
      },
    };
    if (n.type === "group") {
      return (
        <div
          key={n.id}
          {...common}
          className={`absolute rounded-2xl border-2 ${isSel ? "border-[var(--wsd-accent)]" : "border-[color-mix(in_srgb,var(--card,currentColor)_45%,transparent)]"} bg-[color-mix(in_srgb,var(--card,#888)_8%,transparent)]`}
        >
          {n.label && (
            <span className="absolute -top-7 left-0 rounded-md bg-[color-mix(in_srgb,var(--card,#888)_25%,transparent)] px-2 py-0.5 text-[14px] font-medium text-ink">
              {n.label}
            </span>
          )}
          {writable && isSel && <ResizeHandle onDown={(e) => startResize(e, n)} />}
        </div>
      );
    }
    return (
      <div
        key={n.id}
        {...common}
        className={`group absolute flex flex-col overflow-visible rounded-xl border-2 bg-white shadow-sm dark:bg-zinc-900 ${
          isSel ? "border-[var(--wsd-accent)] shadow-lg" : color ? "border-[var(--card)]" : "border-line-subtle"
        }`}
      >
        <div className="min-h-0 flex-1 overflow-hidden rounded-[10px]">
          {n.type === "text" ? (
            editing === n.id ? (
              <textarea
                autoFocus
                defaultValue={n.text}
                aria-label={t("canvas.text")}
                onBlur={(e) => {
                  const text = e.target.value;
                  setEditing(null);
                  if (text !== n.text) updateNodes((x) => (x.id === n.id ? { ...x, text } : x));
                }}
                onKeyDown={(e) => {
                  if (e.key === "Escape") (e.target as HTMLTextAreaElement).blur();
                }}
                className="h-full w-full resize-none bg-transparent p-3 font-mono text-[13px] outline-none"
              />
            ) : (
              <div data-scroll className="h-full overflow-auto p-3 text-[14px]">
                <MarkdownView content={transformWikiSyntax(n.text, { owner, repo, ref: branch, allPaths })} />
              </div>
            )
          ) : n.type === "file" ? (
            <FileCard owner={owner} repo={repo} branch={branch} file={n.file} subpath={n.subpath} allPaths={allPaths} />
          ) : (
            <LinkCard url={n.url} />
          )}
        </div>
        {writable && (
          <>
            {SIDES.map((s) => (
              <button
                key={s}
                type="button"
                data-handle
                aria-label={t("canvas.connect")}
                onPointerDown={(e) => {
                  e.stopPropagation();
                  (e.currentTarget as Element).setPointerCapture(e.pointerId);
                  const p = toWorld(e.clientX, e.clientY);
                  setDrag({ kind: "connect", from: n.id, side: s, x: p.x, y: p.y });
                }}
                style={{ ...sideDot(n, s), transform: "translate(-50%, -50%)" }}
                className={`absolute h-3.5 w-3.5 rounded-full border-2 border-[var(--wsd-accent)] bg-white opacity-0 transition-opacity group-hover:opacity-100 dark:bg-zinc-900 ${isSel ? "opacity-100" : ""}`}
              />
            ))}
            {isSel && <ResizeHandle onDown={(e) => startResize(e, n)} />}
          </>
        )}
      </div>
    );
  };

  function startResize(e: RPointerEvent, n: CanvasNode) {
    e.stopPropagation();
    (e.currentTarget as Element).setPointerCapture(e.pointerId);
    past.current = [...past.current.slice(-HISTORY + 1), latest.current];
    future.current = [];
    setDrag({ kind: "resize", id: n.id, startX: e.clientX, startY: e.clientY, w: n.width, h: n.height });
  }

  const gridSize = 20 * view.zoom;

  return (
    <div className="relative flex min-h-0 flex-1 flex-col">
      <div className="pointer-events-none absolute left-3 top-3 z-10 flex items-center gap-2 text-xs text-ink-muted">
        <span className="pointer-events-auto rounded-md bg-surface-raised/80 px-2 py-1 font-medium text-ink shadow-sm">{baseName(path)}</span>
        {readOnly ? (
          <span>{t("canvas.readOnly")}</span>
        ) : (
          <span data-testid="canvas-save" data-state={saveState}>
            {t(`canvas.save.${saveState}`)}
          </span>
        )}
      </div>
      <div
        ref={boxRef}
        tabIndex={0}
        data-testid="canvas"
        onPointerDown={onBackgroundDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        onDoubleClick={(e) => {
          if (!writable || (e.target as Element).closest("[data-node]")) return;
          const p = toWorld(e.clientX, e.clientY);
          const n = addNode({ type: "text", text: "", width: 260, height: 140, x: p.x - 130, y: p.y - 70 });
          setEditing(n.id);
        }}
        className={`relative min-h-0 flex-1 touch-none select-none overflow-hidden outline-none ${drag?.kind === "pan" ? "cursor-grabbing" : "cursor-default"}`}
        style={{
          backgroundImage: "radial-gradient(circle, color-mix(in srgb, currentColor 18%, transparent) 1px, transparent 1px)",
          backgroundSize: `${gridSize}px ${gridSize}px`,
          backgroundPosition: `${view.x}px ${view.y}px`,
        }}
      >
        <div className="absolute left-0 top-0 origin-top-left" style={{ transform: `translate(${view.x}px, ${view.y}px) scale(${view.zoom})` }}>
          {groups.map(renderNode)}
          <svg className="pointer-events-none absolute left-0 top-0 overflow-visible" width="1" height="1">
            <defs>
              <marker id="canvas-arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="8" markerHeight="8" orient="auto-start-reverse" markerUnits="userSpaceOnUse">
                <path d="M0,0 L10,5 L0,10 z" fill="context-stroke" />
              </marker>
            </defs>
            {canvas.edges.map((e) => {
              const a = byId.get(e.fromNode);
              const b = byId.get(e.toNode);
              if (!a || !b) return null;
              const p = edgePath(a, b, e.fromSide, e.toSide);
              const col = colorOf(e.color) ?? "color-mix(in srgb, currentColor 55%, transparent)";
              const sel = selectedEdge === e.id;
              return (
                <g key={e.id} data-edge={e.id}>
                  <path
                    d={p.d}
                    fill="none"
                    stroke="transparent"
                    strokeWidth={14}
                    className="pointer-events-auto cursor-pointer"
                    onPointerDown={(ev) => {
                      ev.stopPropagation();
                      setSelectedEdge(e.id);
                      setSelected(new Set());
                    }}
                    onDoubleClick={(ev) => {
                      ev.stopPropagation();
                      if (writable) setLabeling({ kind: "edge", id: e.id, value: e.label ?? "" });
                    }}
                  />
                  <path
                    d={p.d}
                    fill="none"
                    stroke={sel ? "var(--wsd-accent)" : col}
                    strokeWidth={sel ? 3 : 2}
                    markerEnd={e.toEnd === "none" ? undefined : "url(#canvas-arrow)"}
                    markerStart={e.fromEnd === "arrow" ? "url(#canvas-arrow)" : undefined}
                  />
                  {e.label && (
                    <foreignObject x={p.mid.x - 80} y={p.mid.y - 14} width={160} height={28} className="overflow-visible">
                      <div className="flex justify-center">
                        <span className="rounded bg-surface-raised px-1.5 py-0.5 text-[12px] text-ink shadow-sm">{e.label}</span>
                      </div>
                    </foreignObject>
                  )}
                </g>
              );
            })}
            {drag?.kind === "connect" && byId.get(drag.from) && (
              <path
                d={edgePath(byId.get(drag.from)!, { x: drag.x, y: drag.y, width: 1, height: 1 }, drag.side).d}
                fill="none"
                stroke="var(--wsd-accent)"
                strokeWidth={2}
                strokeDasharray="6 4"
              />
            )}
          </svg>
          {cards.map(renderNode)}
          {labeling && labelAt && (
            <LabelInput
              at={labelAt}
              value={labeling.value}
              label={labeling.kind === "group" ? t("canvas.groupLabel") : t("canvas.edgeLabel")}
              onDone={(v) => finishLabel(labeling, v)}
            />
          )}
        </div>
        {canvas.nodes.length === 0 && (
          <p className="pointer-events-none absolute inset-0 flex items-center justify-center text-sm text-ink-muted">
            {writable ? t("canvas.emptyHint") : t("canvas.empty")}
          </p>
        )}
      </div>

      {/* The toolbar. */}
      <div className="pointer-events-none absolute inset-x-0 bottom-4 z-10 flex justify-center px-3">
        <div className="wsd-glass wsd-glass-lift pointer-events-auto flex flex-wrap items-center gap-1 rounded-2xl border px-2 py-1.5 text-[13px]">
          {writable && (
            <>
              <ToolButton onClick={() => setEditing(addNode({ type: "text", text: "", width: 260, height: 140 }).id)} label={t("canvas.addText")}>
                <TextCardIcon />
              </ToolButton>
              <ToolButton onClick={() => setPicker(picker === "note" ? null : "note")} label={t("canvas.addNote")}>
                <FileIcon className="h-4 w-4" />
              </ToolButton>
              <ToolButton onClick={() => setPicker(picker === "link" ? null : "link")} label={t("canvas.addLink")}>
                <LinkIcon className="h-4 w-4" />
              </ToolButton>
              <ToolButton onClick={() => addNode({ type: "group", label: t("canvas.group"), width: 600, height: 400 })} label={t("canvas.addGroup")}>
                <GroupFrameIcon />
              </ToolButton>
              <span className="mx-1 h-5 w-px bg-line-subtle" />
            </>
          )}
          <ToolButton onClick={() => zoomAt(boxRef.current!.getBoundingClientRect().left + boxRef.current!.clientWidth / 2, boxRef.current!.getBoundingClientRect().top + boxRef.current!.clientHeight / 2, 1 / 1.2)} label={t("canvas.zoomOut")}>
            −
          </ToolButton>
          <span className="w-12 text-center tabular-nums text-ink-muted">{Math.round(view.zoom * 100)}%</span>
          <ToolButton onClick={() => zoomAt(boxRef.current!.getBoundingClientRect().left + boxRef.current!.clientWidth / 2, boxRef.current!.getBoundingClientRect().top + boxRef.current!.clientHeight / 2, 1.2)} label={t("canvas.zoomIn")}>
            +
          </ToolButton>
          <ToolButton onClick={fit} label={t("canvas.fit")}>
            <FitViewIcon />
          </ToolButton>
          {writable && selectedColorable && (
            <>
              <span className="mx-1 h-5 w-px bg-line-subtle" />
              <button type="button" onClick={() => setColor(undefined)} aria-label={t("canvas.colorNone")} title={t("canvas.colorNone")} className="h-5 w-5 rounded-full border border-line-control" />
              {["1", "2", "3", "4", "5", "6"].map((c) => (
                <button
                  key={c}
                  type="button"
                  onClick={() => setColor(c)}
                  aria-label={t("canvas.color", { n: c })}
                  title={t("canvas.color", { n: c })}
                  style={{ background: colorOf(c)! }}
                  className="h-5 w-5 rounded-full"
                />
              ))}
              <ToolButton onClick={removeSelected} label={t("canvas.delete")}>
                <TrashIcon />
              </ToolButton>
            </>
          )}
        </div>
      </div>

      {picker && (
        <Picker
          kind={picker}
          paths={mdPaths}
          onClose={() => setPicker(null)}
          onPick={(value) => {
            setPicker(null);
            if (picker === "note") addNode({ type: "file", file: value, width: 400, height: 400 });
            else addNode({ type: "link", url: value, width: 400, height: 120 });
          }}
        />
      )}
    </div>
  );
}

function withColor<T extends { color?: string }>(o: T, color: string | undefined): T {
  const next = { ...o };
  if (color) next.color = color;
  else delete next.color;
  return next;
}

function LabelInput({
  at,
  value,
  label,
  onDone,
}: {
  at: { x: number; y: number };
  value: string;
  label: string;
  onDone: (value: string | null) => void;
}) {
  return (
    <input
      autoFocus
      defaultValue={value}
      aria-label={label}
      onPointerDown={(ev) => ev.stopPropagation()}
      onBlur={(ev) => onDone(ev.target.value)}
      onKeyDown={(ev) => {
        if (ev.key === "Enter") onDone((ev.target as HTMLInputElement).value);
        if (ev.key === "Escape") onDone(null);
      }}
      style={{ left: at.x, top: at.y, width: 180 }}
      className="absolute z-10 rounded-md border border-[var(--wsd-accent)] bg-surface-raised px-2 py-1 text-[13px] text-ink outline-none"
    />
  );
}

function ToolButton({ onClick, label, children }: { onClick: () => void; label: string; children: ReactNode }) {
  return (
    <button type="button" onClick={onClick} aria-label={label} title={label} className="grid h-8 min-w-8 place-items-center rounded-lg px-1.5 text-ink hover:bg-fill">
      {children}
    </button>
  );
}

function ResizeHandle({ onDown }: { onDown: (e: RPointerEvent) => void }) {
  return (
    <span
      data-handle
      onPointerDown={onDown}
      className="absolute -bottom-1.5 -right-1.5 h-4 w-4 cursor-nwse-resize rounded-sm border-2 border-[var(--wsd-accent)] bg-white dark:bg-zinc-900"
    />
  );
}

/** A note or image placed on the canvas. A note is read once and shown as it reads. */
function FileCard({
  owner,
  repo,
  branch,
  file,
  subpath,
  allPaths,
}: {
  owner: string;
  repo: string;
  branch: string;
  file: string;
  subpath?: string;
  allPaths: string[];
}) {
  const t = useT();
  const [text, setText] = useState<string | null>(null);
  const [missing, setMissing] = useState(false);
  const isNote = /\.md$/i.test(file);
  useEffect(() => {
    if (!isNote) return;
    let live = true;
    backendFor(owner, repo)
      .readFile({ owner, repo, branch }, file)
      .then((r) => live && setText(r.content))
      .catch(() => live && setMissing(true));
    return () => {
      live = false;
    };
  }, [owner, repo, branch, file, isNote]);

  const title = baseName(file);
  const href = noteHref(owner, repo, file) + (subpath ?? "");
  if (isImage(file)) {
    const url = backendFor(owner, repo).assetUrl(owner, repo, branch, file);
    return url ? (
      // eslint-disable-next-line @next/next/no-img-element -- workspace asset
      <img src={url} alt={title} draggable={false} className="h-full w-full object-contain" />
    ) : (
      <p className="p-3 text-sm text-ink-muted">{title}</p>
    );
  }
  return (
    <div className="flex h-full flex-col">
      <div className="flex shrink-0 items-center gap-2 border-b border-line-subtle px-3 py-1.5">
        {isNote ? (
          <Link href={href} className="truncate text-[13px] font-semibold text-ink hover:underline" draggable={false}>
            {title}
          </Link>
        ) : (
          <span className="truncate text-[13px] font-semibold text-ink">{file}</span>
        )}
      </div>
      <div data-scroll className="min-h-0 flex-1 overflow-auto p-3 text-[14px]">
        {missing ? (
          <p className="text-ink-muted">{t("canvas.fileMissing")}</p>
        ) : !isNote ? (
          <p className="text-ink-muted">{t("canvas.fileOther")}</p>
        ) : text === null ? (
          <p className="text-ink-muted">…</p>
        ) : (
          <MarkdownView content={transformWikiSyntax(text, { owner, repo, ref: branch, allPaths })} />
        )}
      </div>
    </div>
  );
}

function LinkCard({ url }: { url: string }) {
  let host = url;
  try {
    host = new URL(url).host;
  } catch {
    /* shown as written */
  }
  const safe = /^https?:\/\//i.test(url);
  return (
    <div className="flex h-full flex-col justify-center gap-1 p-3">
      <span className="text-[12px] text-ink-muted">{host}</span>
      {safe ? (
        <a href={url} target="_blank" rel="noopener noreferrer" className="break-all text-[13px] text-[var(--wsd-link)] hover:underline" draggable={false}>
          {url}
        </a>
      ) : (
        <span className="break-all text-[13px] text-ink">{url}</span>
      )}
    </div>
  );
}

function Picker({
  kind,
  paths,
  onPick,
  onClose,
}: {
  kind: "note" | "link";
  paths: string[];
  onPick: (value: string) => void;
  onClose: () => void;
}) {
  const t = useT();
  const [q, setQ] = useState("");
  const hits = useMemo(() => {
    const needle = q.toLowerCase();
    return paths.filter((p) => p.toLowerCase().includes(needle)).slice(0, 30);
  }, [paths, q]);
  return (
    <div className="absolute inset-x-0 bottom-20 z-20 flex justify-center px-3">
      <div className="wsd-glass wsd-glass-thick wsd-glass-lift w-full max-w-md rounded-2xl border p-2" role="dialog" aria-label={kind === "note" ? t("canvas.addNote") : t("canvas.addLink")}>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (kind === "link" && /^https?:\/\/\S+$/i.test(q.trim())) onPick(q.trim());
            else if (kind === "note" && hits[0]) onPick(hits[0]);
          }}
        >
          <input
            autoFocus
            value={q}
            onChange={(e) => setQ(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Escape") onClose();
            }}
            placeholder={kind === "note" ? t("canvas.pickNote") : "https://"}
            aria-label={kind === "note" ? t("canvas.pickNote") : t("canvas.addLink")}
            className="w-full rounded-lg border border-line-control bg-transparent px-2 py-1.5 text-sm outline-none focus:border-[var(--wsd-accent)]"
          />
        </form>
        {kind === "note" && (
          <ul className="mt-1 max-h-64 overflow-auto">
            {hits.map((p) => (
              <li key={p}>
                <button type="button" onClick={() => onPick(p)} className="w-full truncate rounded-md px-2 py-1 text-left text-sm hover:bg-fill">
                  {p.replace(/\.md$/i, "")}
                </button>
              </li>
            ))}
            {hits.length === 0 && <li className="px-2 py-1 text-sm text-ink-muted">{t("canvas.noNotes")}</li>}
          </ul>
        )}
      </div>
    </div>
  );
}
