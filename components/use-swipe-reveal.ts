"use client";

import { useEffect, useRef, type RefObject, type TouchEvent } from "react";

import { claimTouch } from "@/components/use-drawer-drag";
import { tapHaptic } from "@/lib/haptics";

/**
 * A row's swipe action, dragged with the finger.
 *
 * It used to measure the swipe when the finger lifted and then open or shut
 * the action — the row did nothing while you were swiping it. Now the action
 * (a delete button the row's own flex layout makes room for) grows under the
 * finger from the first horizontal movement:
 *
 * - Its icon comes in as it is uncovered: small, turned and faint at first,
 *   upright and whole by the time the button is its full width.
 * - Past the open width it keeps going, with resistance, toward a "full
 *   swipe". Crossing that line deepens the red, pops the icon and ticks —
 *   letting go there runs the action straight away (for delete, that means
 *   its confirmation) after the red has swept across the whole row.
 * - Short of it, it settles open with a little overshoot, or shut, by
 *   distance and by how fast it was flicked.
 *
 * Right to open, because left has to stay free for closing the side menu
 * (see file-tree.tsx): a leftward drag only belongs to the row when the row
 * is open, and otherwise is left for the menu's own drag. Whatever the row
 * takes, it marks as claimed so the menu does not move with it.
 */

const OPEN_WIDTH = 80;
const AXIS_LOCK = 8;
const FLICK = 0.35; // px/ms
const SPRING = "cubic-bezier(0.34, 1.56, 0.64, 1)";
const EASE_OUT = "cubic-bezier(0.32, 0.72, 0, 1)";

function setStyles(el: Element | null | undefined, styles: Record<string, string>): void {
  if (!(el instanceof HTMLElement || el instanceof SVGElement)) return;
  for (const [name, value] of Object.entries(styles)) {
    if (value === "") el.style.removeProperty(name);
    else el.style.setProperty(name, value);
  }
}

function rubberBand(over: number, limit: number): number {
  return limit * (1 - 1 / (over / limit + 1));
}

type Gesture = {
  x0: number;
  y0: number;
  axis: "x" | "y" | "none" | null;
  base: number;
  full: number;
  rowWidth: number;
  width: number;
  armed: boolean;
  lastX: number;
  lastT: number;
  velocity: number;
};

export function useSwipeReveal(
  isOpen: boolean,
  onSwipeLeft: () => void,
  onSwipeRight: () => void,
  options: {
    /** The action that is uncovered; its first child is the icon. */
    action?: RefObject<HTMLElement | null>;
    /** Run when the row is swiped all the way across. */
    onFullSwipe?: () => void;
  } = {},
) {
  const g = useRef<Gesture | null>(null);
  const timers = useRef<number[]>([]);
  const openRef = useRef(isOpen);
  useEffect(() => {
    openRef.current = isOpen;
  }, [isOpen]);
  useEffect(() => () => timers.current.forEach((t) => window.clearTimeout(t)), []);

  const later = (ms: number, fn: () => void) => {
    timers.current.push(window.setTimeout(fn, ms));
  };

  /** The button at `width`, its icon drawn as far in as that uncovers it. */
  function paint(button: HTMLElement, width: number, armed: boolean) {
    const p = Math.min(1, width / OPEN_WIDTH);
    setStyles(button, {
      width: `${width}px`,
      "background-color": armed ? "var(--color-red-700, #b91c1c)" : "",
    });
    setStyles(button.firstElementChild, {
      scale: armed ? "1.3" : (0.5 + 0.5 * p).toFixed(3),
      rotate: armed ? "0deg" : `${(-25 * (1 - p)).toFixed(1)}deg`,
      opacity: (0.2 + 0.8 * p).toFixed(3),
    });
  }

  function onTouchStart(e: TouchEvent) {
    const button = options.action?.current;
    timers.current.forEach((t) => window.clearTimeout(t));
    timers.current = [];
    const touch = e.touches[0];
    const rowWidth = button?.parentElement?.getBoundingClientRect().width ?? 300;
    g.current = {
      x0: touch.clientX,
      y0: touch.clientY,
      axis: null,
      base: openRef.current ? OPEN_WIDTH : 0,
      full: Math.max(150, rowWidth * 0.55),
      rowWidth,
      width: openRef.current ? OPEN_WIDTH : 0,
      armed: false,
      lastX: touch.clientX,
      lastT: e.timeStamp,
      velocity: 0,
    };
  }

  function onTouchMove(e: TouchEvent) {
    const s = g.current;
    const button = options.action?.current;
    if (!s || !button || s.axis === "y" || s.axis === "none") return;
    const touch = e.touches[0];
    const dx = touch.clientX - s.x0;
    const dy = touch.clientY - s.y0;
    if (s.axis === null) {
      if (Math.abs(dx) < AXIS_LOCK && Math.abs(dy) < AXIS_LOCK) return;
      if (Math.abs(dy) >= Math.abs(dx)) {
        s.axis = "y";
        return;
      }
      if (dx < 0 && !openRef.current) {
        s.axis = "none"; // the side menu's to close
        return;
      }
      s.axis = "x";
      setStyles(button, { transition: "none" });
      setStyles(button.firstElementChild, {
        transition: `scale 160ms ${SPRING}, rotate 160ms ${SPRING}`,
      });
    }
    claimTouch(e, "row-swipe");

    let width = Math.max(0, s.base + dx);
    if (width > s.full) width = s.full + rubberBand(width - s.full, 60);
    const armed = width >= s.full;
    if (armed !== s.armed) {
      s.armed = armed;
      tapHaptic();
    }
    s.width = width;
    paint(button, width, armed);

    const dt = e.timeStamp - s.lastT;
    if (dt > 0) s.velocity = 0.7 * ((touch.clientX - s.lastX) / dt) + 0.3 * s.velocity;
    s.lastX = touch.clientX;
    s.lastT = e.timeStamp;
  }

  function settle(button: HTMLElement, width: number, ms: number, ease: string) {
    setStyles(button, {
      transition: `width ${ms}ms ${ease}, background-color 200ms ease-out`,
      width: `${width}px`,
      "background-color": "",
    });
    setStyles(button.firstElementChild, {
      transition: `scale ${ms}ms ${SPRING}, rotate ${ms}ms ${SPRING}, opacity ${ms}ms ease-out`,
      scale: width > 0 ? "1" : "0.5",
      rotate: width > 0 ? "0deg" : "-25deg",
      opacity: width > 0 ? "1" : "0",
    });
    // Back to the classes once it is still, so a programmatic open or close
    // (tapping elsewhere shuts the row) animates the ordinary way.
    later(ms + 40, () => {
      setStyles(button, { transition: "", "background-color": "" });
      setStyles(button.firstElementChild, {
        transition: "",
        scale: "",
        rotate: "",
        opacity: "",
      });
    });
  }

  function onTouchEnd(e: TouchEvent) {
    const s = g.current;
    g.current = null;
    const button = options.action?.current;
    if (!s || s.axis !== "x" || !button) return;
    e.stopPropagation();

    if (s.armed && options.onFullSwipe) {
      // The red takes the whole row, then the action runs and the row
      // closes behind it.
      setStyles(button, { transition: `width 180ms ${EASE_OUT}`, width: `${s.rowWidth}px` });
      later(200, () => {
        options.onFullSwipe?.();
        settle(button, 0, 260, EASE_OUT);
        onSwipeLeft();
      });
      return;
    }

    const toOpen =
      Math.abs(s.velocity) > FLICK ? s.velocity > 0 : s.width >= OPEN_WIDTH / 2;
    if (toOpen) {
      settle(button, OPEN_WIDTH, 420, SPRING);
      if (!openRef.current) {
        tapHaptic();
        onSwipeRight();
      }
    } else {
      settle(button, 0, 260, EASE_OUT);
      if (openRef.current) onSwipeLeft();
    }
  }

  function onTouchCancel() {
    const s = g.current;
    g.current = null;
    const button = options.action?.current;
    if (!s || s.axis !== "x" || !button) return;
    settle(button, s.base, 260, EASE_OUT);
  }

  return { onTouchStart, onTouchMove, onTouchEnd, onTouchCancel };
}
