"use client";

// The workspace's graph view: every note and the links between them.
//
// The notes are the ones the home reads (useWorkspaceNotes — the search index
// on GitHub, the store itself locally), so opening the graph costs no request
// of its own. The graph is built from them (lib/workspace/graph-data.ts) and
// drawn by GraphCanvas. Over it, a small panel: a filter, which notes to
// include, and the folders the colours stand for; and in the corner, zoom.
//
// Colours are by top-level folder — the one grouping every workspace has —
// for the eight biggest; anything else is the neutral ink.

import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";

import { GraphCanvas, type GraphCanvasHandle } from "@/components/graph/graph-canvas";
import { useHeaderSlot } from "@/components/header-slot-context";
import { useT } from "@/components/i18n";
import { useWorkspaceNotes } from "@/components/use-workspace-notes";
import { redirectToLoginExpired } from "@/lib/auth/callback-url";
import { storageKey } from "@/lib/branding";
import { buildGraph, topFolders, type GraphNode, type GraphOptions } from "@/lib/workspace/graph-data";
import { noteHref } from "@/lib/workspace/workspace-ref";

/**
 * One hue per folder, at a lightness that holds on a light page and a dark
 * one alike, so the same folder is the same colour in both.
 */
const PALETTE = [
  "oklch(0.62 0.15 255)",
  "oklch(0.67 0.16 40)",
  "oklch(0.64 0.14 155)",
  "oklch(0.62 0.15 305)",
  "oklch(0.74 0.14 85)",
  "oklch(0.64 0.18 355)",
  "oklch(0.68 0.11 210)",
  "oklch(0.62 0.1 125)",
];

const OPTIONS_KEY = storageKey("graphOptions");
const DEFAULT_OPTIONS: GraphOptions = { orphans: true, unresolved: false };

function readOptions(): GraphOptions {
  try {
    const raw = JSON.parse(localStorage.getItem(OPTIONS_KEY) ?? "null") as Partial<GraphOptions> | null;
    return {
      orphans: typeof raw?.orphans === "boolean" ? raw.orphans : DEFAULT_OPTIONS.orphans,
      unresolved: typeof raw?.unresolved === "boolean" ? raw.unresolved : DEFAULT_OPTIONS.unresolved,
    };
  } catch {
    return DEFAULT_OPTIONS;
  }
}

const inDotDir = (path: string) => path.split("/").some((seg) => seg.startsWith("."));

export function GraphScreen({ owner, repo, gitRef }: { owner: string; repo: string; gitRef: string }) {
  const t = useT();
  const router = useRouter();
  const slot = useHeaderSlot();
  const { notes } = useWorkspaceNotes(owner, repo, gitRef, redirectToLoginExpired);

  // Per device, like the rest of how a screen is set out.
  const [options, setOptions] = useState<GraphOptions>(DEFAULT_OPTIONS);
  const [showDotDirs, setShowDotDirs] = useState(false);
  useEffect(() => {
    /* eslint-disable react-hooks/set-state-in-effect -- read from localStorage, which the server render cannot see */
    setOptions(readOptions());
    setShowDotDirs(localStorage.getItem(storageKey("showDotDirs")) === "true");
    /* eslint-enable react-hooks/set-state-in-effect */
  }, []);
  const toggle = (key: keyof GraphOptions) =>
    setOptions((o) => {
      const next = { ...o, [key]: !o[key] };
      try {
        localStorage.setItem(OPTIONS_KEY, JSON.stringify(next));
      } catch {
        // Not kept; the choice still applies until the page is left.
      }
      return next;
    });

  const graph = useMemo(
    () =>
      buildGraph(
        (notes ?? []).filter((n) => /\.md$/i.test(n.path) && (showDotDirs || !inDotDir(n.path))),
        options,
      ),
    [notes, options, showDotDirs],
  );
  const folders = useMemo(() => topFolders(graph.nodes, PALETTE.length), [graph]);
  // Null is the neutral ink, which the canvas reads from the theme itself.
  const colorFor = useMemo(() => {
    const index = new Map(folders.map((f, i) => [f, PALETTE[i]]));
    return (node: GraphNode) => index.get(node.folder) ?? null;
  }, [folders]);

  const [query, setQuery] = useState("");
  const filter = query.trim().toLowerCase();
  const firstMatch = useMemo(
    () =>
      filter
        ? graph.nodes.find((n) => !n.ghost && (n.title.toLowerCase().includes(filter) || n.id.toLowerCase().includes(filter)))
        : undefined,
    [graph, filter],
  );

  const canvas = useRef<GraphCanvasHandle>(null);
  const open = (node: GraphNode) => {
    if (node.ghost) return;
    router.push(noteHref(owner, repo, node.id));
  };

  // Browser tab title, as the home sets its own (see home-screen.tsx for why
  // it is put back when the route's metadata replaces it).
  useEffect(() => {
    const title = t("graph.title");
    slot?.setTitle(title);
    const expected = document.title;
    const observer = new MutationObserver(() => {
      if (document.title !== expected) slot?.setTitle(title);
    });
    observer.observe(document.head, { subtree: true, childList: true, characterData: true });
    return () => {
      observer.disconnect();
      slot?.setTitle(null);
    };
    // `slot` is a fresh object each shell render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [t]);

  const counts = { nodes: graph.nodes.filter((n) => !n.ghost).length, links: graph.links.length };
  const chip = (on: boolean) =>
    `rounded-full border px-2.5 py-1 text-xs outline-none transition-colors focus-visible:ring-2 focus-visible:ring-blue-500/60 ${
      on
        ? "border-blue-500/60 bg-blue-500/15 text-blue-700 dark:border-blue-400/60 dark:bg-blue-400/20 dark:text-blue-100"
        : "border-line text-ink-muted hover:bg-fill-soft hover:text-ink-soft"
    }`;
  const zoomButton =
    "flex h-9 w-9 items-center justify-center rounded-full text-ink-muted outline-none hover:bg-fill hover:text-ink focus-visible:ring-2 focus-visible:ring-blue-500/60 touch:h-11 touch:w-11";

  return (
    <main className="relative min-h-0 flex-1 overflow-hidden" aria-busy={notes === null || undefined}>
      {notes !== null && graph.nodes.length > 0 && (
        <GraphCanvas
          ref={canvas}
          graph={graph}
          colorFor={colorFor}
          filter={filter}
          onOpen={open}
          label={t("graph.canvas", counts)}
        />
      )}

      {notes !== null && graph.nodes.length === 0 && (
        <div className="absolute inset-0 flex flex-col items-center justify-center gap-1 px-6 text-center">
          <p className="text-sm text-ink-soft">{t("graph.empty")}</p>
          {!options.orphans && <p className="text-xs text-ink-faint">{t("graph.emptyHint")}</p>}
        </div>
      )}

      {/* The panel: below the phone's menu button, at the desktop's left. */}
      <section
        aria-label={t("graph.options")}
        className="wsd-glass wsd-glass-lift absolute left-3 right-3 top-[calc(var(--wsd-top-inset)+4rem)] z-10 flex flex-col gap-2.5 rounded-2xl border p-3 sm:right-auto sm:w-72 md:left-4 md:top-[calc(var(--wsd-top-inset)+0.75rem)]"
      >
        <input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && firstMatch) open(firstMatch);
            if (e.key === "Escape") setQuery("");
          }}
          placeholder={t("graph.filter")}
          aria-label={t("graph.filter")}
          spellCheck={false}
          className="w-full rounded-lg border border-line bg-transparent px-2.5 py-1.5 text-sm text-ink outline-none placeholder:text-ink-faint focus:border-blue-500/60"
        />
        <div className="flex flex-wrap gap-1.5">
          <button type="button" aria-pressed={options.orphans} onClick={() => toggle("orphans")} className={chip(options.orphans)}>
            {t("graph.orphans")}
          </button>
          <button type="button" aria-pressed={options.unresolved} onClick={() => toggle("unresolved")} className={chip(options.unresolved)}>
            {t("graph.unresolved")}
          </button>
        </div>
        {notes !== null && (
          <p className="text-xs tabular-nums text-ink-faint">{t("graph.count", counts)}</p>
        )}
        {folders.length > 0 && (
          <ul className="hidden flex-wrap gap-x-3 gap-y-1 sm:flex">
            {folders.map((f, i) => (
              <li key={f} className="flex min-w-0 items-center gap-1.5 text-xs text-ink-muted">
                <span aria-hidden="true" className="h-2 w-2 shrink-0 rounded-full" style={{ background: PALETTE[i] }} />
                <span className="max-w-[9rem] truncate">{f}</span>
              </li>
            ))}
            <li className="flex items-center gap-1.5 text-xs text-ink-muted">
              <span aria-hidden="true" className="h-2 w-2 shrink-0 rounded-full bg-ink-muted" />
              {t("graph.root")}
            </li>
          </ul>
        )}
      </section>

      {notes !== null && graph.nodes.length > 0 && (
        <div className="wsd-glass wsd-glass-lift absolute bottom-[calc(1.5rem+var(--wsd-safe-bottom))] left-4 z-10 flex items-center gap-0.5 rounded-full border px-1 py-1">
          <button type="button" aria-label={t("graph.zoomOut")} onClick={() => canvas.current?.zoomBy(1 / 1.4)} className={zoomButton}>
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
              <path d="M5 12h14" />
            </svg>
          </button>
          <button type="button" aria-label={t("graph.fit")} onClick={() => canvas.current?.fit()} className={zoomButton}>
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M4 9V5a1 1 0 0 1 1-1h4M15 4h4a1 1 0 0 1 1 1v4M20 15v4a1 1 0 0 1-1 1h-4M9 20H5a1 1 0 0 1-1-1v-4" />
            </svg>
          </button>
          <button type="button" aria-label={t("graph.zoomIn")} onClick={() => canvas.current?.zoomBy(1.4)} className={zoomButton}>
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
              <path d="M5 12h14M12 5v14" />
            </svg>
          </button>
        </div>
      )}

      {notes === null && (
        <div className="absolute inset-0 flex items-center justify-center">
          <span className="h-5 w-5 animate-spin rounded-full border-2 border-line border-t-ink-muted" aria-hidden="true" />
        </div>
      )}
    </main>
  );
}
