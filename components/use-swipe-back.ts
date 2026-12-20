"use client";

import { useEffect, useRef, type TouchEvent } from "react";

import { startsOnControl } from "@/components/sheet-gesture-guard";

// A sideways swipe inside a sheet or dialog: "back", the way it is on the
// screen behind it.
//
// The side menu and the note's edge swipe-back are attached to the shell, and
// a touch inside a sheet reaches them — a portaled sheet is still inside the
// shell as far as React's events go. So swiping across the "⋯" sheet used to
// open the side menu behind it. Now an open dialog keeps those two out
// (`overlayOpen`), and the dialog itself takes the swipe as "back": a step back
// inside it when it has steps (the note's history page → its menu, a settings
// category → the list), and closed when it is already at its first.

const MOBILE = "(max-width: 767.98px)";
const MIN_DISTANCE = 56;

/** A dialog is open: the shell's own swipes stay out of its way. */
export function overlayOpen(): boolean {
  return typeof document !== "undefined" && document.querySelector('[aria-modal="true"]') !== null;
}

// Something under the finger that scrolls sideways owns a sideways swipe.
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

/** Touch handlers that call `onBack` on a rightward swipe, on a phone. */
export function useSwipeBack(onBack: () => void) {
  const start = useRef<{ x: number; y: number } | null>(null);
  const onBackRef = useRef(onBack);
  useEffect(() => {
    onBackRef.current = onBack;
  }, [onBack]);

  function onTouchStart(e: TouchEvent) {
    start.current = null;
    if (e.touches.length > 1 || !window.matchMedia(MOBILE).matches) return;
    if (startsOnControl(e.target) || startsOnHorizontalScroller(e.target)) return;
    start.current = { x: e.touches[0].clientX, y: e.touches[0].clientY };
  }

  function onTouchEnd(e: TouchEvent) {
    const s = start.current;
    start.current = null;
    if (!s) return;
    const dx = e.changedTouches[0].clientX - s.x;
    const dy = e.changedTouches[0].clientY - s.y;
    if (dx < MIN_DISTANCE || Math.abs(dx) < Math.abs(dy) * 1.5) return;
    onBackRef.current();
  }

  return { onTouchStart, onTouchEnd };
}
