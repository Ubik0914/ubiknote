"use client";

import {
  useCallback,
  useEffect,
  useRef,
  type Dispatch,
  type RefObject,
  type SetStateAction,
  type TouchEvent,
} from "react";

import { overlayOpen } from "@/components/use-swipe-back";
import { tapHaptic } from "@/lib/haptics";

/**
 * The phone's side menu, dragged with the finger rather than toggled at the
 * end of a swipe.
 *
 * It used to measure a swipe when the finger lifted and then play the slide —
 * so for the whole of the gesture nothing moved, and the menu arrived after
 * you had finished asking for it. Now it is attached to the finger from the
 * moment the gesture is recognisably horizontal:
 *
 * - The menu tracks the finger, the backdrop darkens with it, and the menu's
 *   contents drift in from slightly further left and fade up, so the panel
 *   reads as having depth rather than as a flat sheet being pulled.
 * - Past halfway it ticks (a short vibration where the platform has one): the
 *   point where letting go changes from "back" to "through".
 * - Pulled past fully open it stretches a little, sprung, and gives way
 *   rather than stopping dead.
 * - Let go and it settles by where it was *and* how fast it was going: a flick
 *   finishes the move even from a short way in. Opening settles with a slight
 *   overshoot; closing does not, because a panel leaving should just leave.
 *
 * Everything during the drag is written straight to the elements' styles —
 * nothing goes through React state on a move, so it keeps up with the finger.
 * React state changes once, on release, and the inline styles are cleared once
 * the settle has finished so the classes are back in charge.
 *
 * Phones only: from `md` the menu is in the page, not over it.
 */

const MOBILE = "(max-width: 767.98px)";
/** Movement before the gesture is called horizontal or vertical. */
const AXIS_LOCK = 10;
/** px/ms; faster than this and the direction decides, not the position. */
const FLICK = 0.45;
/** How far the contents trail the panel when it is closed, in px. */
const PARALLAX = 28;
const OPEN_EASE = "cubic-bezier(0.34, 1.32, 0.64, 1)";
const CLOSE_EASE = "cubic-bezier(0.32, 0.72, 0, 1)";

type Gesture = {
  x0: number;
  y0: number;
  axis: "x" | "y" | "none" | null;
  /** The drag began where something else owns a rightward swipe. */
  openBlocked: boolean;
  wasOpen: boolean;
  width: number;
  lastX: number;
  lastT: number;
  velocity: number;
  /** Which side of halfway the last frame was on, for the tick. */
  pastHalf: boolean;
};

/** Marked by a gesture lower down that has already claimed this touch. */
export function claimTouch(e: TouchEvent, owner: string): void {
  (e.nativeEvent as unknown as { wsdClaimed?: string }).wsdClaimed = owner;
}
function claimedBy(e: TouchEvent): string | undefined {
  return (e.nativeEvent as unknown as { wsdClaimed?: string }).wsdClaimed;
}

// True when `target` sits inside something that scrolls sideways (a wide
// table, a code block): a rightward drag there scrolls it, it does not open
// the menu.
function startsOnHorizontalScroller(target: EventTarget | null): boolean {
  let node = target instanceof Element ? target : null;
  while (node) {
    if (node.scrollWidth > node.clientWidth + 1) {
      const overflowX = window.getComputedStyle(node).overflowX;
      if (overflowX === "auto" || overflowX === "scroll") return true;
    }
    node = node.parentElement;
  }
  return false;
}

/**
 * Write inline styles. A function of its own because every write here is to
 * an element the hook was handed, and that is what it is for: the menu is
 * moved under the finger without a React render per frame.
 */
function setStyles(el: HTMLElement | null, styles: Record<string, string>): void {
  if (!el) return;
  for (const [name, value] of Object.entries(styles)) {
    if (value === "") el.style.removeProperty(name);
    else el.style.setProperty(name, value);
  }
}

/** Give way past the end: the further it is pulled, the less it moves. */
function rubberBand(over: number, limit: number): number {
  return limit * (1 - 1 / (over / limit + 1));
}

export function useDrawerDrag(
  open: boolean,
  setOpen: Dispatch<SetStateAction<boolean>>,
  refs: {
    panel: RefObject<HTMLElement | null>;
    scrim: RefObject<HTMLElement | null>;
    contents: RefObject<HTMLElement | null>;
  },
) {
  const g = useRef<Gesture | null>(null);
  const settleTimer = useRef<number | null>(null);
  const openRef = useRef(open);
  useEffect(() => {
    openRef.current = open;
  }, [open]);

  const clearInline = useCallback(() => {
    const { panel, scrim, contents } = refs;
    const none = {
      transition: "",
      translate: "",
      scale: "",
      opacity: "",
      "box-shadow": "",
      visibility: "",
      "transform-origin": "",
    };
    setStyles(panel.current, none);
    setStyles(scrim.current, none);
    setStyles(contents.current, none);
  }, [refs]);

  useEffect(
    () => () => {
      if (settleTimer.current !== null) window.clearTimeout(settleTimer.current);
    },
    [],
  );

  // The contents' own entrance (`.wsd-drawer-contents` in globals.css) is
  // for a menu opened by its button. One opened by dragging has already
  // brought them in under the finger, so the drag marks them and the mark is
  // lifted once the menu is shut again — ready for the next button press.
  useEffect(() => {
    if (!open) refs.contents.current?.removeAttribute("data-dragged");
  }, [open, refs]);

  /** Draw the menu `progress` of the way open (0 shut, 1 open). */
  const paint = useCallback(
    (x: number, width: number, stretch: number) => {
      const panel = refs.panel.current;
      const scrim = refs.scrim.current;
      const contents = refs.contents.current;
      const progress = Math.min(1, Math.max(0, 1 + x / width));
      setStyles(panel, {
        translate: `${x}px 0`,
        scale: stretch === 1 ? "" : `${stretch} 1`,
        "transform-origin": "left center",
        "box-shadow": `0 0 ${Math.round(48 * progress)}px rgb(0 0 0 / ${(0.32 * progress).toFixed(3)})`,
      });
      setStyles(scrim, { visibility: "visible", opacity: progress.toFixed(3) });
      setStyles(contents, {
        translate: `${(-(1 - progress) * PARALLAX).toFixed(1)}px 0`,
        opacity: (0.5 + 0.5 * progress).toFixed(3),
      });
      return progress;
    },
    [refs],
  );

  function onTouchStart(e: TouchEvent) {
    g.current = null;
    if (!window.matchMedia(MOBILE).matches) return;
    // A sheet or dialog is open: a sideways swipe is its own "back"
    // (components/use-swipe-back.ts), not the side menu behind it.
    if (overlayOpen()) return;
    const touch = e.touches[0];
    const panel = refs.panel.current;
    if (!panel || e.touches.length > 1) return;
    if (settleTimer.current !== null) {
      // A new drag during the settle: take over from wherever it is.
      window.clearTimeout(settleTimer.current);
      settleTimer.current = null;
      clearInline();
    }
    const claimed = claimedBy(e);
    g.current = {
      x0: touch.clientX,
      y0: touch.clientY,
      axis: claimed ? "none" : null,
      openBlocked: startsOnHorizontalScroller(e.target),
      wasOpen: openRef.current,
      width: panel.getBoundingClientRect().width || window.innerWidth * 0.9,
      lastX: touch.clientX,
      lastT: e.timeStamp,
      velocity: 0,
      pastHalf: openRef.current,
    };
  }

  function onTouchMove(e: TouchEvent) {
    const s = g.current;
    if (!s || s.axis === "none" || s.axis === "y") return;
    if (claimedBy(e)) {
      s.axis = "none";
      return;
    }
    const touch = e.touches[0];
    const dx = touch.clientX - s.x0;
    const dy = touch.clientY - s.y0;

    if (s.axis === null) {
      if (Math.abs(dx) < AXIS_LOCK && Math.abs(dy) < AXIS_LOCK) return;
      if (Math.abs(dy) >= Math.abs(dx)) {
        s.axis = "y";
        return;
      }
      // Horizontal. An open menu answers both ways (left closes, right
      // stretches); a shut one only to a rightward drag it is allowed to have.
      if (!s.wasOpen && (dx < 0 || s.openBlocked)) {
        s.axis = "none";
        return;
      }
      s.axis = "x";
      setStyles(refs.panel.current, { transition: "none" });
      setStyles(refs.scrim.current, { transition: "none" });
      setStyles(refs.contents.current, { transition: "none" });
    }

    const width = s.width;
    let x = (s.wasOpen ? 0 : -width) + dx;
    let stretch = 1;
    if (x > 0) {
      stretch = 1 + rubberBand(x, 80) / width;
      x = 0;
    } else if (x < -width) {
      x = -width;
    }
    const progress = paint(x, width, stretch);

    const pastHalf = progress > 0.5;
    if (pastHalf !== s.pastHalf) {
      s.pastHalf = pastHalf;
      tapHaptic();
    }

    const dt = e.timeStamp - s.lastT;
    if (dt > 0) {
      // Smoothed, so one jittery frame at the end cannot decide the outcome.
      s.velocity = 0.7 * ((touch.clientX - s.lastX) / dt) + 0.3 * s.velocity;
    }
    s.lastX = touch.clientX;
    s.lastT = e.timeStamp;
  }

  function finish(e: TouchEvent | null) {
    const s = g.current;
    g.current = null;
    if (!s || s.axis !== "x") return;
    const panel = refs.panel.current;
    const scrim = refs.scrim.current;
    const contents = refs.contents.current;
    if (!panel) return;

    const x = parseFloat(panel.style.translate) || 0;
    const progress = Math.min(1, Math.max(0, 1 + x / s.width));
    const toOpen =
      Math.abs(s.velocity) > FLICK ? s.velocity > 0 : progress > 0.5;
    if (e) e.stopPropagation();

    // Proportional to what is left to travel, so a nearly-finished drag does
    // not crawl the last few pixels.
    const remaining = toOpen ? 1 - progress : progress;
    const ms = Math.round(180 + 220 * remaining);
    const ease = toOpen ? OPEN_EASE : CLOSE_EASE;

    setStyles(panel, {
      transition: `translate ${ms}ms ${ease}, scale 320ms ${OPEN_EASE}, box-shadow ${ms}ms ${CLOSE_EASE}`,
      translate: toOpen ? "0px 0" : `${-s.width}px 0`,
      scale: "1 1",
      "box-shadow": toOpen ? "0 0 48px rgb(0 0 0 / 0.32)" : "0 0 0 rgb(0 0 0 / 0)",
    });
    setStyles(scrim, {
      transition: `opacity ${ms}ms ${CLOSE_EASE}`,
      opacity: toOpen ? "1" : "0",
    });
    if (toOpen) contents?.setAttribute("data-dragged", "true");
    setStyles(contents, {
      transition: `translate ${ms + 60}ms ${ease}, opacity ${ms}ms ${CLOSE_EASE}`,
      translate: toOpen ? "0px 0" : `${-PARALLAX}px 0`,
      opacity: toOpen ? "1" : "0.5",
    });
    if (toOpen !== s.wasOpen) tapHaptic();
    setOpen(toOpen);

    settleTimer.current = window.setTimeout(() => {
      settleTimer.current = null;
      clearInline();
    }, ms + 80);
  }

  return {
    onTouchStart,
    onTouchMove,
    onTouchEnd: (e: TouchEvent) => finish(e),
    onTouchCancel: () => finish(null),
  };
}
