"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type RefObject } from "react";

import { useWorkspaceEvent } from "@/lib/workspace/events";
import type { PaneLayout } from "@/lib/workspace/note-panes";
import { spareLimit, wantedSpares, type TabStrip } from "@/lib/workspace/pane-spares";
import { paneFrame } from "@/lib/workspace/pane-window";
import { noteHref, notePathFromHref } from "@/lib/workspace/workspace-ref";

/** A frame the window has made. Its `src` never changes: that would load it again. */
export type StockFrame = { key: string; src: string };

type Info = {
  /** The address it is at, or on its way to. */
  href: string;
  ready: boolean;
  /** When it was last sent somewhere. */
  since: number;
  /** When its note was last written since it was read; 0 for never. */
  written: number;
  /** Spoken for by a split that is waiting for it, or closed and on its way out. */
  held: boolean;
  waiting: Set<() => void>;
};

/** A split waits this long for a note that is not open yet, then goes ahead. */
const WAIT_MS = 1500;
/** A page that has not said it is drawn by now never will: a note that is gone. */
const LOAD_MS = 8000;
/** Opening one takes the same thread as typing and scrolling: only in a pause. */
const QUIET_MS = 500;
const SETTLED_MS = 1500;

const pathOnly = (href: string) => href.split(/[?#]/)[0];

/**
 * The frames the panes show, and those kept ready for the next split: the
 * notes that have tabs are opened out of sight, one after another, once the
 * note on screen is up. Splitting then shows a frame that is drawn already.
 *
 * A frame cannot be moved in the document without loading again, so all of
 * them stand in one list in the order they were made, and a pane says which
 * one it shows.
 */
export function usePaneFrames({
  owner,
  repo,
  layout,
  layoutRef,
  strips,
  onPage,
  dragged,
}: {
  owner: string;
  repo: string;
  layout: PaneLayout | null;
  /** The same as it is now, and not as it was last drawn. */
  layoutRef: RefObject<PaneLayout | null>;
  strips: readonly TabStrip[];
  onPage: boolean;
  dragged: string | null;
}) {
  const [stock, setStockState] = useState<StockFrame[]>(() =>
    Object.values(layout?.panes ?? {}).map((p) => ({ key: p.frame, src: p.href })),
  );
  const stockRef = useRef(stock);
  const setStock = useCallback((change: (s: StockFrame[]) => StockFrame[]) => {
    stockRef.current = change(stockRef.current);
    setStockState(stockRef.current);
  }, []);
  const framesRef = useRef(new Map<string, HTMLIFrameElement>());
  const info = useRef(new Map<string, Info>());
  const [news, setNews] = useState(0);
  const tell = useCallback(() => setNews((n) => n + 1), []);

  const pathIn = useCallback((href: string) => notePathFromHref(owner, repo, pathOnly(href)), [owner, repo]);

  const isSpare = useCallback(
    (key: string) => !Object.values(layoutRef.current?.panes ?? {}).some((p) => p.frame === key),
    [layoutRef],
  );
  const infoOf = useCallback((key: string, href = ""): Info => {
    let i = info.current.get(key);
    if (!i) {
      i = { href, ready: false, since: Date.now(), written: 0, held: false, waiting: new Set() };
      info.current.set(key, i);
    }
    return i;
  }, []);

  const add = useCallback(
    (href: string): string => {
      const key = `f${Math.random().toString(36).slice(2, 9)}`;
      infoOf(key, href);
      setStock((s) => [...s, { key, src: href }]);
      return key;
    },
    [infoOf, setStock],
  );
  const drop = useCallback(
    (keys: readonly string[]) => {
      for (const key of keys) {
        framesRef.current.delete(key);
        info.current.delete(key);
      }
      setStock((s) => s.filter((f) => !keys.includes(f.key)));
    },
    [setStock],
  );
  /** Sends a spare to an address; `afresh` also when it is there already. */
  const send = useCallback(
    (key: string, href: string, afresh = false) => {
      const i = infoOf(key);
      Object.assign(i, { href, ready: false, since: Date.now(), written: 0 });
      const el = framesRef.current.get(key);
      const frame = afresh ? null : paneFrame(el);
      if (frame) frame.go(href, true);
      else if (el?.contentWindow?.location.pathname + (el?.contentWindow?.location.search ?? "") === href) {
        el?.contentWindow?.location.reload();
      } else el?.contentWindow?.location.replace(href);
    },
    [infoOf],
  );

  const ready = useCallback(
    (key: string) => {
      const i = infoOf(key);
      i.ready = true;
      for (const go of [...i.waiting]) go();
      tell();
    },
    [infoOf, tell],
  );
  const at = useCallback(
    (key: string, href: string) => {
      const i = infoOf(key);
      // One sent elsewhere still says where it was before.
      if (i.ready || i.href === "") i.href = href;
    },
    [infoOf],
  );

  /** A frame with that page in it, drawn if it can be had in time. */
  const take = useCallback(
    async (href: string): Promise<string> => {
      const path = pathIn(href);
      const same = stockRef.current.find(({ key }) => {
        const i = info.current.get(key);
        return i && !i.held && isSpare(key) && path !== null && pathIn(i.href) === path;
      })?.key;
      const key = same ?? add(href);
      const i = infoOf(key);
      i.held = true;
      // Written since it was read, or wanted in the editor: opened again.
      if (same && (i.written > 0 || href !== pathOnly(href))) send(key, href, true);
      if (!i.ready) {
        await new Promise<void>((resolve) => {
          const done = () => {
            clearTimeout(timer);
            i.waiting.delete(done);
            resolve();
          };
          const timer = setTimeout(done, WAIT_MS);
          i.waiting.add(done);
        });
      }
      return key;
    },
    [add, infoOf, isSpare, pathIn, send],
  );
  /** Shown in a pane from now on. */
  const wake = useCallback((key: string) => {
    const i = info.current.get(key);
    if (i) i.held = false;
    paneFrame(framesRef.current.get(key))?.wake();
  }, []);
  /** Out of its pane, and gone for good after `ms`. */
  const retire = useCallback(
    (key: string, ms: number) => {
      infoOf(key).held = true;
      setTimeout(() => drop([key]), ms);
    },
    [drop, infoOf],
  );

  useWorkspaceEvent(
    "notes-written",
    useCallback(
      (e) => {
        if (e.owner !== owner || e.repo !== repo) return;
        for (const i of info.current.values()) {
          const path = pathIn(i.href);
          if (e.paths === "all" || (path !== null && e.paths.includes(path))) i.written = Date.now();
        }
        tell();
      },
      [owner, repo, pathIn, tell],
    ),
  );

  // ── keeping them ready ───────────────────────────────────────────────────

  const lastInput = useRef(0);
  useEffect(() => {
    const on = () => void (lastInput.current = Date.now());
    const kinds = ["keydown", "wheel", "pointerdown"] as const;
    for (const k of kinds) window.addEventListener(k, on, { capture: true, passive: true });
    return () => {
      for (const k of kinds) window.removeEventListener(k, on, { capture: true });
    };
  }, []);

  const wanted = useMemo(
    () =>
      wantedSpares(strips, {
        onPage,
        first: dragged,
        limit: spareLimit((globalThis.navigator as { deviceMemory?: number } | undefined)?.deviceMemory),
      }),
    [strips, onPage, dragged],
  );
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    let idle: number | undefined;
    const wait = (ms: number) => {
      timer = setTimeout(() => {
        const quiet = Date.now() - lastInput.current;
        if (quiet < QUIET_MS) wait(QUIET_MS - quiet);
        else if (typeof window.requestIdleCallback === "function") {
          idle = window.requestIdleCallback(() => step(), { timeout: 2000 });
        } else step();
      }, ms);
    };
    const step = () => {
      const now = Date.now();
      const spares = stockRef.current.flatMap(({ key }) => {
        const i = infoOf(key);
        return isSpare(key) && !i.held ? [{ key, i, path: pathIn(i.href) }] : [];
      });
      const has = (path: string) => spares.some((s) => s.path === path);
      const missing = wanted.find((path) => !has(path));
      const over = spares.filter((s) => s.path === null || !wanted.includes(s.path));
      const loading = spares.filter((s) => !s.i.ready && now - s.i.since < LOAD_MS);
      // One at a time, but for the one being dragged: that is wanted now.
      if (loading.length > 0 && !(dragged !== null && missing === dragged)) {
        wait(LOAD_MS);
        return;
      }
      if (missing !== undefined) {
        const again = over.find((s) => s.i.ready);
        if (again) send(again.key, noteHref(owner, repo, missing));
        else add(noteHref(owner, repo, missing));
        tell();
        return;
      }
      const old = spares.filter((s) => s.i.written > 0);
      const settled = old.find((s) => now - s.i.written >= SETTLED_MS);
      if (settled) {
        send(settled.key, pathOnly(settled.i.href), true);
        tell();
      } else if (old.length > 0) wait(SETTLED_MS);
      // Its tab was closed.
      if (over.length > 0 && dragged === null) drop(over.map((s) => s.key));
    };
    if (dragged !== null) step();
    else wait(QUIET_MS);
    return () => {
      clearTimeout(timer);
      if (idle !== undefined) window.cancelIdleCallback?.(idle);
    };
  }, [wanted, dragged, news, owner, repo, add, drop, infoOf, isSpare, pathIn, send, tell]);

  return { stock, framesRef, isSpare, ready, at, take, wake, retire };
}
