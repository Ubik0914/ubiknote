"use client";

import { useRef, type TouchEvent } from "react";

import { claimTouch } from "@/components/use-drawer-drag";
import { overlayOpen } from "@/components/use-swipe-back";

// Only a swipe that begins within this many pixels of the left edge counts —
// starting further in would hijack text selection and horizontal scrolling
// inside the note body.
const EDGE_WIDTH = 24;
const MIN_SWIPE_DISTANCE = 48;

/**
 * Left-edge swipe-back gesture for the note content pane. Mirrors
 * use-sidebar-swipe.ts: a touchend threshold check, not a live-tracked drag.
 * The directional view transition wired in workspace-shell.tsx supplies the
 * actual slide animation once `onSwipeBack` navigates.
 */
export function useNoteSwipeBack(onSwipeBack: () => void) {
  const touchStartX = useRef(0);
  const touchStartY = useRef(0);
  const startedOnEdge = useRef(false);

  function onTouchStart(e: TouchEvent) {
    touchStartX.current = e.touches[0].clientX;
    touchStartY.current = e.touches[0].clientY;
    // Not under an open sheet or dialog: the swipe is its "back", not the note's.
    startedOnEdge.current = touchStartX.current <= EDGE_WIDTH && !overlayOpen();
    // An edge swipe is a "back", not the side menu: tell the menu's drag
    // (higher up, and live now) to leave this touch alone from the start.
    if (startedOnEdge.current) claimTouch(e, "note-back");
  }

  function onTouchEnd(e: TouchEvent) {
    if (!startedOnEdge.current) return;
    const dx = e.changedTouches[0].clientX - touchStartX.current;
    const dy = e.changedTouches[0].clientY - touchStartY.current;
    if (dx < MIN_SWIPE_DISTANCE || Math.abs(dx) < Math.abs(dy)) return;
    // This edge-swipe is claiming the gesture — stop it from also reaching
    // the sidebar's own open swipe higher up, which would otherwise react to
    // the same rightward drag and open the sidebar underneath the navigation.
    e.stopPropagation();
    onSwipeBack();
  }

  return { onTouchStart, onTouchEnd };
}
