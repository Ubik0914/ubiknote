import type { Box, Side } from "@/lib/workspace/note-panes";

/** Out of the way fast, then settling: the drawer's curve, a little quicker. */
const EASE = "cubic-bezier(0.32, 0.72, 0, 1)";
export const PANE_MS = 320;

const still = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;

function play(el: HTMLElement, frames: Keyframe[], ms: number): void {
  if (still()) return;
  for (const a of el.getAnimations()) if (a.id === "wsd-pane") a.cancel();
  el.animate(frames, { id: "wsd-pane", duration: ms, easing: EASE });
}

/**
 * A pane that went from one place to another. It has its new size at once —
 * its text is set again once, and not sixty times a second — and slides from
 * where it was, with what it gained uncovered on the way.
 */
export function glide(el: HTMLElement, from: Box, to: Box): void {
  if (from.x === to.x && from.y === to.y && from.w === to.w && from.h === to.h) return;
  const right = Math.max(0, to.w - from.w);
  const bottom = Math.max(0, to.h - from.h);
  play(
    el,
    [
      { transform: `translate(${from.x - to.x}px, ${from.y - to.y}px)`, clipPath: `inset(0px ${right}px ${bottom}px 0px)` },
      { transform: "translate(0px, 0px)", clipPath: "inset(0px 0px 0px 0px)" },
    ],
    PANE_MS,
  );
}

/** A new pane, coming up from its side and under those that make room for it.
 * Never drawn outside its own place, and only part of the way: all the way, and
 * there would be a hole in the window until it is there. */
export function enter(el: HTMLElement, side: Side, to: Box): void {
  const x = Math.round(to.w * 0.25) * (side === "left" ? -1 : side === "right" ? 1 : 0);
  const y = Math.round(to.h * 0.25) * (side === "top" ? -1 : side === "bottom" ? 1 : 0);
  play(
    el,
    [
      {
        opacity: 0,
        zIndex: 0,
        transform: `translate(${x}px, ${y}px)`,
        clipPath: `inset(${Math.max(0, -y)}px ${Math.max(0, x)}px ${Math.max(0, y)}px ${Math.max(0, -x)}px)`,
      },
      { opacity: 1, offset: 0.5 },
      { opacity: 1, zIndex: 0, transform: "translate(0px, 0px)", clipPath: "inset(0px 0px 0px 0px)" },
    ],
    PANE_MS,
  );
}

export function appear(el: HTMLElement): void {
  play(el, [{ opacity: 0 }, { opacity: 1 }], 200);
}

/** The tabs of a strip, from where they stood before. */
export function shiftTab(el: HTMLElement, by: number | null): void {
  play(
    el,
    by === null
      ? [{ opacity: 0, transform: "translateY(6px)" }, { opacity: 1, transform: "none" }]
      : [{ transform: `translateX(${by}px)` }, { transform: "none" }],
    220,
  );
}
