"use client";

import { useEffect, useRef, type PointerEvent, type RefObject, type TouchEvent } from "react";

import { startsOnControl } from "@/components/sheet-gesture-guard";
import { tapHaptic } from "@/lib/haptics";

/**
 * A bottom sheet held by the finger: dragged down it follows, past a line or
 * flicked it goes, short of that it springs back.
 *
 * Two ways in. The grabber (and the strip around it) takes pointer events, so
 * a mouse can drag it as well as a finger. The list takes touches, but only a
 * downward pull that starts with the list already scrolled to the top — the
 * list's own scroll wins until there is none left, so scrolling back up
 * through results never turns into a close.
 *
 * Everything during the drag is written straight to the elements' styles, as
 * the side menu's drag is (components/use-drawer-drag.ts): no React render
 * per frame. The sheet and the scrim go back to their classes on release.
 * Upward, the sheet gives a little and resists — there is nowhere for it to
 * go, and a hard stop under the finger reads as broken.
 */

const DISMISS_PX = 120;
const FLICK = 0.5; // px/ms
const AXIS_LOCK = 6;

function setStyles(el: HTMLElement | null, styles: Record<string, string>): void {
  if (!el) return;
  for (const [name, value] of Object.entries(styles)) {
    if (value === "") el.style.removeProperty(name);
    else el.style.setProperty(name, value);
  }
}

function rubberBand(over: number, limit: number): number {
  return limit * (1 - 1 / (over / limit + 1));
}

type Drag = {
  y0: number;
  x0: number;
  axis: "y" | "x" | null;
  dy: number;
  lastY: number;
  lastT: number;
  velocity: number;
  armed: boolean;
  fromList: boolean;
};

export function useSheetDrag(
  refs: {
    sheet: RefObject<HTMLElement | null>;
    scrim: RefObject<HTMLElement | null>;
    grabber: RefObject<HTMLElement | null>;
    list: RefObject<HTMLElement | null>;
  },
  onDismiss: () => void,
) {
  const drag = useRef<Drag | null>(null);
  const dismissRef = useRef(onDismiss);
  useEffect(() => {
    dismissRef.current = onDismiss;
  }, [onDismiss]);

  function begin(y: number, x: number, t: number, fromList: boolean) {
    drag.current = { y0: y, x0: x, axis: null, dy: 0, lastY: y, lastT: t, velocity: 0, armed: false, fromList };
  }

  function move(y: number, x: number, t: number): boolean {
    const d = drag.current;
    if (!d) return false;
    const dy = y - d.y0;
    if (d.axis === null) {
      if (Math.abs(dy) < AXIS_LOCK && Math.abs(x - d.x0) < AXIS_LOCK) return false;
      if (Math.abs(x - d.x0) > Math.abs(dy) || (d.fromList && dy < 0)) {
        drag.current = null;
        return false;
      }
      d.axis = "y";
      setStyles(refs.sheet.current, { transition: "none" });
      setStyles(refs.scrim.current, { transition: "none" });
    }
    const height = refs.sheet.current?.getBoundingClientRect().height || 600;
    const offset = dy >= 0 ? dy : -rubberBand(-dy, 40);
    d.dy = offset;
    setStyles(refs.sheet.current, { transform: `translateY(${offset.toFixed(1)}px)` });
    setStyles(refs.scrim.current, {
      opacity: Math.max(0, 1 - Math.max(0, offset) / height).toFixed(3),
    });
    const armed = offset >= DISMISS_PX;
    if (armed !== d.armed) {
      d.armed = armed;
      tapHaptic();
      refs.grabber.current?.toggleAttribute("data-armed", armed);
    }
    // The grabber stretches with the pull, as if it were what was being pulled.
    setStyles(refs.grabber.current, {
      scale: `${(1 + Math.min(0.6, Math.abs(offset) / 300)).toFixed(3)} 1`,
    });
    const dt = t - d.lastT;
    if (dt > 0) d.velocity = 0.7 * ((y - d.lastY) / dt) + 0.3 * d.velocity;
    d.lastY = y;
    d.lastT = t;
    return true;
  }

  function end() {
    const d = drag.current;
    drag.current = null;
    if (!d || d.axis !== "y") return;
    const go = d.dy >= DISMISS_PX || (d.velocity > FLICK && d.dy > 24);
    // Back to the classes: the sheet's own transition carries it from where
    // the finger left it — home with a spring, or away (data-phase="closing").
    setStyles(refs.sheet.current, { transition: "", transform: "" });
    setStyles(refs.scrim.current, { transition: "", opacity: "" });
    setStyles(refs.grabber.current, { scale: "" });
    refs.grabber.current?.removeAttribute("data-armed");
    if (go) dismissRef.current();
  }

  // At the top when the list is, and so is every scroller between the finger
  // and the sheet: a sheet with two panes must not close from a pull on one
  // that still has somewhere to scroll back to.
  const atTop = (target: EventTarget | null) => {
    if ((refs.list.current?.scrollTop ?? 0) > 0) return false;
    for (let el = target instanceof Element ? target : null; el && el !== refs.sheet.current; el = el.parentElement) {
      if (el.scrollTop > 0) return false;
    }
    return true;
  };

  return {
    grabber: {
      onPointerDown: (e: PointerEvent) => {
        (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
        begin(e.clientY, e.clientX, e.timeStamp, false);
      },
      onPointerMove: (e: PointerEvent) => {
        move(e.clientY, e.clientX, e.timeStamp);
      },
      onPointerUp: () => end(),
      onPointerCancel: () => end(),
    },
    list: {
      onTouchStart: (e: TouchEvent) => {
        // A swipe that starts on a control (a slider, a switch, a field) is
        // the control's, not the sheet's (components/sheet-gesture-guard.ts).
        if (!atTop(e.target) || startsOnControl(e.target)) return;
        const t = e.touches[0];
        begin(t.clientY, t.clientX, e.timeStamp, true);
      },
      onTouchMove: (e: TouchEvent) => {
        const t = e.touches[0];
        move(t.clientY, t.clientX, e.timeStamp);
      },
      onTouchEnd: () => end(),
      onTouchCancel: () => end(),
    },
  };
}
