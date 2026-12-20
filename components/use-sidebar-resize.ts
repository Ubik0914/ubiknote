"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";

import {
  clampSidebarWidth,
  fitSidebarWidth,
  SIDEBAR_DEFAULT_WIDTH,
  SIDEBAR_MAX_WIDTH,
  SIDEBAR_MIN_WIDTH,
} from "@/lib/workspace/sidebar-width";
import { storageKey } from "@/lib/branding";

const useBrowserLayoutEffect = typeof window !== "undefined" ? useLayoutEffect : useEffect;

/**
 * How far the pointer has to move before a press on the divider counts as a
 * drag.
 *
 * Not a nicety: while a drag is in progress the shell covers the window with
 * an overlay (to keep the resize cursor and stop the page selecting text), and
 * that overlay used to go up on the press itself. The mouse-up then landed on
 * the overlay rather than on the divider, so the browser never produced a
 * `click` — and never a `dblclick` either. Waiting for actual movement means a
 * click stays a click, and a drag still gets its overlay the moment it starts.
 */
const DRAG_THRESHOLD_PX = 3;

/**
 * The file list, as the sidebar is currently drawing it.
 *
 * `[data-sidebar-tree]` marks the column (workspace-shell.tsx) and
 * `span.truncate` is every row's name — the class is there precisely because
 * that text is the part that gets clipped, which makes it the part a fit has
 * to measure. A clipped element still reports its full text width through
 * `scrollWidth`, so nothing has to be re-rendered or measured off-screen.
 */
function visibleRowWidths(): number[] {
  const tree = document.querySelector<HTMLElement>("[data-sidebar-tree]");
  if (!tree) return [];
  // From the sidebar's own left edge, so indentation, icons and the column's
  // padding are all inside the number — they are what pushes a name right.
  const left = (tree.closest("aside") ?? tree).getBoundingClientRect().left;
  const widths: number[] = [];
  for (const label of tree.querySelectorAll<HTMLElement>("span.truncate")) {
    const rect = label.getBoundingClientRect();
    // A row inside a collapsed folder is not rendered at all; one that is
    // hidden measures as nothing. Neither is on screen, so neither counts.
    if (rect.width === 0) continue;
    widths.push(rect.left - left + label.scrollWidth);
  }
  return widths;
}

/**
 * Desktop sidebar resize: owns the width and the resizing state, hydrates the
 * width from localStorage, persists it, drives the drag through window mouse
 * listeners, and fits the column to its contents on a double-click.
 *
 * Call `startResize()` on the handle's mousedown and `fitToContent()` on its
 * double-click (workspace-shell.tsx).
 */
export function useSidebarResize() {
  const [sidebarWidth, setSidebarWidth] = useState(SIDEBAR_DEFAULT_WIDTH);
  // Held down, and held down *and moved*. Only the second one is a resize.
  const [pressed, setPressed] = useState(false);
  const [resizing, setResizing] = useState(false);
  const pressXRef = useRef(0);
  const draggingRef = useRef(false);

  // Hydrate the device-local width before paint to avoid a resize jump.
  useBrowserLayoutEffect(() => {
    const storedWidth = localStorage.getItem(storageKey("sidebarWidth"));
    if (storedWidth !== null) {
      const n = Number(storedWidth);
      if (Number.isFinite(n)) {
        setSidebarWidth(Math.min(SIDEBAR_MAX_WIDTH, Math.max(SIDEBAR_MIN_WIDTH, n)));
      }
    }
  }, []);

  useEffect(() => {
    if (!pressed) return;
    function onMove(e: MouseEvent) {
      if (!draggingRef.current) {
        if (Math.abs(e.clientX - pressXRef.current) < DRAG_THRESHOLD_PX) return;
        draggingRef.current = true;
        setResizing(true);
      }
      setSidebarWidth(clampSidebarWidth(e.clientX));
    }
    function onUp() {
      draggingRef.current = false;
      setPressed(false);
      setResizing(false);
    }
    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", onUp);
    return () => {
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mouseup", onUp);
    };
  }, [pressed]);

  useEffect(() => {
    if (resizing) return;
    localStorage.setItem(storageKey("sidebarWidth"), String(sidebarWidth));
  }, [sidebarWidth, resizing]);

  /** The divider was pressed at `clientX`; a drag begins if the pointer moves. */
  function startResize(clientX: number) {
    pressXRef.current = clientX;
    setPressed(true);
  }

  /**
   * Widen (or narrow) the sidebar until every name it is showing fits on its
   * line.
   *
   * What it measures is the rows on screen — not the tree behind them. Double
   * -clicking the divider is a request to read the names that are currently
   * clipped, so a folder nobody has opened has no say in the answer, and
   * opening one changes it. It is also why nothing here guesses at a font or
   * an indent: the rows are already laid out in the font and at the depth
   * they are drawn at, and the browser has measured them.
   *
   * A very long name does not get to take the screen: the fit stops at a
   * quarter of the window (lib/workspace/sidebar-width.ts), and that row stays
   * clipped. Dragging is still free to go wider.
   */
  function fitToContent() {
    setSidebarWidth(fitSidebarWidth(visibleRowWidths(), window.innerWidth));
  }

  return { sidebarWidth, resizing, startResize, fitToContent };
}
