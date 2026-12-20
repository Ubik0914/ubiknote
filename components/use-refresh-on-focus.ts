"use client";

import { useEffect, useRef } from "react";

/** Away for less than this and coming back is a glance, not a return. */
export const MIN_AWAY_MS = 10_000;
/**
 * Never more often than this, however the tab is being flicked about. It is
 * the window the search index already revalidates on, so a person working
 * across two windows pays for one round of requests rather than one per hop.
 */
export const MIN_BETWEEN_MS = 30_000;

/**
 * Run something when the workspace comes back to the foreground.
 *
 * The case this exists for: the vault was changed somewhere else — another
 * device, the GitHub web UI, a script — while this tab sat in the background.
 * Coming back to a file tree and a note that still show yesterday's state, with
 * no hint that they do, is the whole problem; a refresh at the moment attention
 * returns is when it costs nothing and is worth the most.
 *
 * "Away" is hidden *or* unfocused, because the two are different exits: a phone
 * backgrounds the tab, a desktop leaves it on screen behind another window.
 * "Back" is visible *and* focused, so a window that is revealed but not clicked
 * into does not count — the moment of return is the click.
 *
 * Three guards, all for the same reason: a refresh is not free, and a tab that
 * is being flicked past should not spend requests.
 *  - away for less than MIN_AWAY_MS is a glance (copying a link, reading a
 *    notification) and nothing can plausibly have changed;
 *  - MIN_BETWEEN_MS between runs, so a flurry of blur/focus costs one refresh;
 *  - offline does nothing, since there is no remote to ask.
 *
 * Safe to point at a note being edited: what arrives is reconciled against the
 * buffer rather than replacing it (lib/workspace/note-base.ts).
 */
export function useRefreshOnFocus(
  refresh: () => void,
  { enabled = true, minAwayMs = MIN_AWAY_MS }: { enabled?: boolean; minAwayMs?: number } = {},
) {
  // Through a ref so the listeners bind once: the callback is a fresh closure
  // on every render, and re-binding on each would be churn for nothing.
  const refreshRef = useRef(refresh);
  useEffect(() => {
    refreshRef.current = refresh;
  });

  useEffect(() => {
    if (!enabled || typeof document === "undefined") return;

    // Null while in the foreground; the moment we left, otherwise.
    let leftAt: number | null = null;
    let lastRun = 0;

    const away = () => document.hidden || !document.hasFocus();

    const onLeave = () => {
      if (leftAt === null && away()) leftAt = Date.now();
    };

    const onReturn = () => {
      if (away()) return;
      const since = leftAt;
      leftAt = null;
      if (since === null) return;
      const now = Date.now();
      if (now - since < minAwayMs) return;
      if (now - lastRun < MIN_BETWEEN_MS) return;
      // `navigator.onLine` false is conclusive; true is only a guess, which is
      // fine — a refresh that fails leaves what is on screen where it is.
      if (typeof navigator !== "undefined" && navigator.onLine === false) return;
      lastRun = now;
      refreshRef.current();
    };

    const onVisibility = () => (document.hidden ? onLeave() : onReturn());

    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("blur", onLeave);
    window.addEventListener("focus", onReturn);
    return () => {
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("blur", onLeave);
      window.removeEventListener("focus", onReturn);
    };
  }, [enabled, minAwayMs]);
}
