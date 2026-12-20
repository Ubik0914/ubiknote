"use client";

import { useRef, useState, type TouchEvent } from "react";

// How far the content can stretch, and how much it lags the finger — mirrors
// use-pull-to-search.ts's resistance/max-travel shape.
const MAX_BOUNCE_PX = 48;
const RESISTANCE = 0.4;

/**
 * iOS-style rubber-band bounce at a scroll container's *bottom* edge only —
 * the top edge is left alone wherever pull-to-search already lives there
 * (the file tree, and the note body's read view). Native scrolling is never
 * touched; this only stretches the content once scrollTop is already pinned
 * at the max and the finger keeps pulling past it.
 *
 * Reads scroll position off `e.currentTarget` rather than keeping its own
 * ref, so the touch handlers can be composed onto a scroll container that
 * already has another gesture (and ref) of its own — see how the file tree
 * and note body wire this up alongside usePullToSearch.
 *
 * Apply `contentStyle` to a single wrapper around everything inside the
 * scroll container.
 */
export function useBottomEdgeBounce() {
  const touchStartY = useRef(0);
  const pulling = useRef(false);
  const [pull, setPull] = useState(0);
  const [releasing, setReleasing] = useState(false);

  function atBottom(el: HTMLElement): boolean {
    return el.scrollHeight - el.scrollTop - el.clientHeight <= 1;
  }

  function onTouchStart(e: TouchEvent<HTMLElement>) {
    const el = e.currentTarget;
    if (atBottom(el)) {
      touchStartY.current = e.touches[0].clientY;
      pulling.current = true;
      setReleasing(false);
    } else {
      pulling.current = false;
    }
  }

  function onTouchMove(e: TouchEvent<HTMLElement>) {
    if (!pulling.current) return;
    const el = e.currentTarget;
    if (!atBottom(el)) {
      // A normal scroll away from the edge cancels the bounce.
      pulling.current = false;
      setPull(0);
      return;
    }
    const dy = e.touches[0].clientY - touchStartY.current;
    setPull(dy < 0 ? Math.max(dy * RESISTANCE, -MAX_BOUNCE_PX) : 0);
  }

  function onTouchEnd() {
    if (!pulling.current) return;
    pulling.current = false;
    setReleasing(true);
    setPull(0);
  }

  return {
    onTouchStart,
    onTouchMove,
    onTouchEnd,
    contentStyle: {
      transform: pull !== 0 ? `translateY(${pull}px)` : undefined,
      transition: releasing ? "transform 200ms ease-out" : undefined,
    },
  };
}
