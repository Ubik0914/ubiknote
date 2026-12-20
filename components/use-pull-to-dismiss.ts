"use client";

import { useRef, useState, type RefObject, type TouchEvent } from "react";

import { startsOnControl } from "@/components/sheet-gesture-guard";

// How far the sheet can be dragged, how much it lags the finger, and how far it
// has to come before letting go closes it. The same shape as
// use-pull-to-search.ts, which is the gesture this is the other half of:
// there, pulling down from the top of a list opens something; here, pulling
// down from the top of what it opened puts it away again.
const MAX_PULL = 180;
const RESISTANCE = 0.65;
const DISMISS_THRESHOLD = 96;
/** Longer than any sheet's exit, so the offset outlasts the sheet. */
const RESET_AFTER_DISMISS_MS = 400;

/**
 * Pull a sheet down from its top edge to dismiss it, iOS-style.
 *
 * Tracking starts only when the sheet's own scroll body is already at the top,
 * so an ordinary scroll back up through the content never turns into a close
 * — the content wins until there is no more of it, which is what "scroll
 * further up from the top" means.
 *
 * The scroll body is passed in rather than owned here: the caller already has
 * a ref on its list (for keyboard scrolling), and two refs on one element means
 * a ref callback writing into a hook's return value, which is both awkward and
 * something the lint rules rightly refuse.
 *
 * Returns the distance for the caller to translate the sheet by, and a flag
 * for the moment after release when it should spring rather than track. The
 * caller applies the transform to a *wrapper* around its glass, never to the
 * glass itself: a transform on the same element cancels backdrop-filter in
 * Chromium, and on an ancestor it makes that ancestor the backdrop root. At
 * rest the distance is 0 and the caller is expected to drop the transform
 * entirely rather than write an identity one, which is enough to flatten it.
 */
export function usePullToDismiss(
  onDismiss: () => void,
  scrollBodyRef: RefObject<HTMLElement | null>,
) {
  const startY = useRef(0);
  const tracking = useRef(false);
  const [pull, setPull] = useState(0);
  const [releasing, setReleasing] = useState(false);

  function atTop(): boolean {
    const el = scrollBodyRef.current;
    return !el || el.scrollTop <= 0;
  }

  function onPullStart(e: TouchEvent) {
    // A swipe that starts on a control (a slider, a switch, a field) is the
    // control's, not the sheet's (components/sheet-gesture-guard.ts).
    if (!atTop() || startsOnControl(e.target)) {
      tracking.current = false;
      return;
    }
    startY.current = e.touches[0].clientY;
    tracking.current = true;
    setReleasing(false);
  }

  function onPullMove(e: TouchEvent) {
    if (!tracking.current) return;
    if (!atTop()) {
      tracking.current = false;
      setPull(0);
      return;
    }
    const dy = e.touches[0].clientY - startY.current;
    setPull(dy > 0 ? Math.min(dy * RESISTANCE, MAX_PULL) : 0);
  }

  function onPullEnd() {
    if (!tracking.current) return;
    tracking.current = false;
    const far = pull >= DISMISS_THRESHOLD;
    if (far) {
      // Let go far enough: the sheet goes on down from where the finger left
      // it (its own exit animation), rather than springing back up to the
      // top first and then leaving. The offset is dropped once the sheet is
      // gone, so the next one opens where it should.
      setReleasing(false);
      onDismiss();
      window.setTimeout(() => setPull(0), RESET_AFTER_DISMISS_MS);
      return;
    }
    setReleasing(true);
    setPull(0);
  }

  return {
    pull,
    releasing,
    /** True once the pull is far enough that letting go will close it. */
    armed: pull >= DISMISS_THRESHOLD,
    onPullStart,
    onPullMove,
    onPullEnd,
  };
}
