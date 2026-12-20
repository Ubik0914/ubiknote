"use client";

import { useEffect, useRef, type RefObject, type TouchEvent } from "react";

import { tapHaptic } from "@/lib/haptics";

/**
 * Pull down at the top of a note to read it again, held by the finger the
 * whole way.
 *
 *  - Pulling: the note follows the finger (with resistance), and the badge
 *    above it fills its ring and turns its arrow as the pull grows.
 *  - Past the line: a tick, the ring closes with a pop, the arrow points up —
 *    letting go now refreshes.
 *  - Refreshing: the note holds a little way down and the ring spins until the
 *    refresh has finished (never shorter than a beat, so it does not flash).
 *  - Done: the ring draws a check, then the note springs back up.
 *  - Short of the line: it springs back, nothing happens.
 *
 * Every frame is written straight to the elements (`data-state`, a couple of
 * custom properties and a transform); React renders nothing while the finger
 * moves. The badge's look for each state is in globals.css (.wsd-ptr).
 */

const THRESHOLD = 76;
const HOLD = 60;
const MAX = 150;
const MIN_SPIN_MS = 650;
const DONE_MS = 750;
const SPRING = "cubic-bezier(0.3, 1.4, 0.5, 1)";

function setStyles(el: HTMLElement | null, styles: Record<string, string>): void {
  if (!el) return;
  for (const [name, value] of Object.entries(styles)) {
    if (value === "") el.style.removeProperty(name);
    else el.style.setProperty(name, value);
  }
}

export function usePullToRefresh(
  refs: {
    scroller: RefObject<HTMLElement | null>;
    content: RefObject<HTMLElement | null>;
    badge: RefObject<HTMLElement | null>;
  },
  refresh: () => Promise<unknown>,
  enabled: boolean,
) {
  const g = useRef<{ y0: number; x0: number; axis: "y" | "x" | null; pull: number; armed: boolean } | null>(null);
  const busy = useRef(false);
  const timers = useRef<number[]>([]);
  const refreshRef = useRef(refresh);
  useEffect(() => {
    refreshRef.current = refresh;
  }, [refresh]);
  useEffect(() => () => timers.current.forEach((t) => window.clearTimeout(t)), []);

  const later = (ms: number, fn: () => void) => timers.current.push(window.setTimeout(fn, ms));

  function paint(pull: number, state: string) {
    const p = Math.min(1, pull / THRESHOLD);
    setStyles(refs.content.current, { transform: pull > 0 ? `translateY(${pull.toFixed(1)}px)` : "" });
    const badge = refs.badge.current;
    if (!badge) return;
    badge.setAttribute("data-state", state);
    setStyles(badge, {
      "--ptr-progress": p.toFixed(3),
      "--ptr-pull": `${pull.toFixed(1)}px`,
    });
  }

  function settle(to: number, state: string, ms = 520) {
    setStyles(refs.content.current, { transition: `transform ${ms}ms ${SPRING}` });
    setStyles(refs.badge.current, { transition: `opacity 240ms ease-out` });
    paint(to, state);
    later(ms + 40, () => {
      setStyles(refs.content.current, { transition: "" });
      setStyles(refs.badge.current, { transition: "" });
    });
  }

  function onTouchStart(e: TouchEvent) {
    if (!enabled || busy.current) return;
    if ((refs.scroller.current?.scrollTop ?? 1) > 0) return;
    const t = e.touches[0];
    g.current = { y0: t.clientY, x0: t.clientX, axis: null, pull: 0, armed: false };
  }

  function onTouchMove(e: TouchEvent) {
    const s = g.current;
    if (!s) return;
    const t = e.touches[0];
    const dy = t.clientY - s.y0;
    if (s.axis === null) {
      if (Math.abs(dy) < 6 && Math.abs(t.clientX - s.x0) < 6) return;
      if (dy <= 0 || Math.abs(t.clientX - s.x0) > Math.abs(dy)) {
        g.current = null;
        return;
      }
      s.axis = "y";
      setStyles(refs.content.current, { transition: "none" });
    }
    // Resistance that grows with the pull: easy at first, heavy near the end.
    const pull = Math.max(0, MAX * (1 - 1 / ((dy * 0.55) / MAX + 1)));
    s.pull = pull;
    const armed = pull >= THRESHOLD;
    if (armed !== s.armed) {
      s.armed = armed;
      tapHaptic();
    }
    paint(pull, armed ? "armed" : "pull");
  }

  function onTouchEnd() {
    const s = g.current;
    g.current = null;
    if (!s || s.axis !== "y") return;
    if (!s.armed) {
      settle(0, "idle");
      return;
    }
    busy.current = true;
    settle(HOLD, "refreshing", 420);
    const started = Date.now();
    void Promise.resolve()
      .then(() => refreshRef.current())
      .catch(() => undefined)
      .then(() => {
        const wait = Math.max(0, MIN_SPIN_MS - (Date.now() - started));
        later(wait, () => {
          paint(HOLD, "done");
          tapHaptic();
          later(DONE_MS, () => {
            settle(0, "idle", 560);
            later(600, () => {
              busy.current = false;
            });
          });
        });
      });
  }

  return { onTouchStart, onTouchMove, onTouchEnd, onTouchCancel: onTouchEnd };
}
