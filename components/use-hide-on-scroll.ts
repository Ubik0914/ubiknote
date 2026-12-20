"use client";

import { useEffect, useRef, useState } from "react";

// A deliberate scroll must cover this much cumulative distance in one
// direction before it flips the toolbar.
const DIRECTION_THRESHOLD_PX = 8;
// ...and must keep moving in that direction across at least this many
// consecutive frames. A real drag or momentum scroll moves the content every
// frame for a good while; a programmatic scroll — CodeMirror pulling the caret
// back into view as you type past the bottom, or the read⇄edit switch
// restoring its position — is a single-frame jump followed by stillness, so it
// never builds a run this long and never counts.
const MIN_RUN_FRAMES = 3;
// Never hide near the very top — there's nothing to scroll past yet.
const ALWAYS_VISIBLE_BELOW_PX = 24;

/**
 * Reports whether a toolbar tied to `getElement()`'s scroll position should be
 * visible: shown near the top and while scrolling up, hidden while scrolling
 * down.
 *
 * Direction comes purely from coordinate arithmetic: the element's scrollTop
 * is sampled every animation frame and compared with the previous sample. No
 * scroll or touch listeners are involved. That matters for two reasons this
 * hook has been bitten by before:
 *
 * - `getElement` usually reads a ref (the read pane's div, or CodeMirror's
 *   scroller through the editor handle). Populating a ref does not re-render,
 *   so anything that read it during render saw `null` on the mount that
 *   created the element and kept seeing that until some unrelated re-render —
 *   a fresh note's first scroll gesture did nothing until a touch happened to
 *   trigger one. Sampling calls `getElement()` afresh each frame instead.
 * - Telling a user's scroll apart from the editor's own scroll-into-view
 *   needed touch tracking, which could miss the gesture that landed before its
 *   listener existed. Motion continuity across frames (see MIN_RUN_FRAMES)
 *   makes the same distinction from coordinates alone.
 *
 * A fresh element always starts visible.
 */
export function useHideOnScroll(getElement: () => HTMLElement | null): boolean {
  const [visible, setVisible] = useState(true);

  // The latest getElement closes over the caller's current mode (read vs
  // edit); the frame loop below is set up once, so it reads through this ref
  // rather than capturing the first render's closure.
  const getElementRef = useRef(getElement);
  useEffect(() => {
    getElementRef.current = getElement;
  });

  useEffect(() => {
    let frame = 0;
    let lastEl: HTMLElement | null = null;
    let lastY = 0;
    // The current run of same-direction motion: where it started, which way
    // it's going (0 = none), and how many consecutive frames it has lasted.
    let runStartY = 0;
    let runDirection: -1 | 0 | 1 = 0;
    let runFrames = 0;

    function resetRun(y: number) {
      runStartY = y;
      runDirection = 0;
      runFrames = 0;
    }

    function tick() {
      frame = requestAnimationFrame(tick);
      const el = getElementRef.current();
      if (el !== lastEl) {
        // New scroller (or none yet): start over from its current position and
        // show the toolbar, as on any freshly opened view.
        lastEl = el;
        lastY = el?.scrollTop ?? 0;
        resetRun(lastY);
        setVisible(true);
        return;
      }
      if (!el) return;

      const y = el.scrollTop;
      const delta = y - lastY;
      lastY = y;

      if (y <= ALWAYS_VISIBLE_BELOW_PX) {
        setVisible(true);
        resetRun(y);
        return;
      }
      if (delta === 0) {
        // Stillness ends the run — the next movement has to prove itself
        // again. This is what filters out one-frame programmatic jumps.
        resetRun(y);
        return;
      }
      const direction: -1 | 1 = delta > 0 ? 1 : -1;
      if (direction !== runDirection) {
        runStartY = lastY - delta;
        runDirection = direction;
        runFrames = 0;
      }
      runFrames += 1;
      if (runFrames >= MIN_RUN_FRAMES && Math.abs(y - runStartY) > DIRECTION_THRESHOLD_PX) {
        setVisible(direction < 0);
        // Keep the run alive but re-anchor so continued movement re-confirms
        // rather than re-triggering on every subsequent frame.
        runStartY = y;
      }
    }

    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, []);

  return visible;
}
