"use client";

import { useRef, type Dispatch, type SetStateAction, type TouchEvent } from "react";

// True when `target` sits inside an element that can scroll horizontally (a
// wide table, code block, image row, etc.). The open-swipe uses this to bow out
// so a right drag scrolls that element instead of opening the sidebar.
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
 * Horizontal-swipe gesture to toggle the mobile sidebar. Extracted from
 * workspace-shell.tsx (#168). Left-swipe closes, right-swipe opens; the open gesture
 * bows out when it began on a horizontally scrollable element so a right drag
 * scrolls that element instead. Attach the returned handlers to the shell root.
 */
export function useSidebarSwipe(
  sidebarOpen: boolean,
  setSidebarOpen: Dispatch<SetStateAction<boolean>>,
) {
  const touchStartX = useRef(0);
  const touchStartY = useRef(0);
  const swipeOpenBlocked = useRef(false);

  function onTouchStart(e: TouchEvent) {
    touchStartX.current = e.touches[0].clientX;
    touchStartY.current = e.touches[0].clientY;
    swipeOpenBlocked.current = startsOnHorizontalScroller(e.target);
  }

  function onTouchEnd(e: TouchEvent) {
    const dx = e.changedTouches[0].clientX - touchStartX.current;
    const dy = e.changedTouches[0].clientY - touchStartY.current;
    if (Math.abs(dx) < Math.abs(dy) || Math.abs(dx) < 48) return;
    if (dx < 0 && sidebarOpen) {
      setSidebarOpen(false);
    } else if (dx > 0 && !sidebarOpen && !swipeOpenBlocked.current) {
      setSidebarOpen(true);
    }
  }

  return { onTouchStart, onTouchEnd };
}
