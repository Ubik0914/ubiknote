"use client";

import { useCallback, useEffect, useMemo, useState } from "react";

/**
 * True from the moment a file input is opened until the OS picker goes away.
 *
 * The picker is a window the page cannot see: `<input type="file">` reports a
 * choice but says nothing about being open, and while it is up the page keeps
 * running — timers included. That is the problem this solves. The autosave
 * debounce would otherwise expire mid-pick and commit the note on its own,
 * moments before the picked image is uploaded and its embed inserted, turning
 * one edit into two commits.
 *
 * Dismissal is inferred from the page coming back, which covers both shapes of
 * picker without needing to know which one is in use:
 *
 *   - a desktop picker is a separate OS window, so the page blurs and `focus`
 *     fires when it closes — whether a file was chosen or not;
 *   - a phone's picker is a whole screen, so the page is hidden and
 *     `visibilitychange` fires on the way back.
 *
 * Both fire on cancel as well as on choose, so there is no path that leaves
 * this stuck on — which matters, since stuck-on would silently disable
 * autosaving for the rest of the session.
 */
export function useFilePickerOpen(): {
  /** Whether a picker is currently up. */
  open: boolean;
  /** Call immediately before opening the picker. */
  markOpened: () => void;
  /** Call when the input reports a choice — the picker has closed by then. */
  markClosed: () => void;
} {
  const [open, setOpen] = useState(false);
  const markOpened = useCallback(() => setOpen(true), []);
  const markClosed = useCallback(() => setOpen(false), []);

  useEffect(() => {
    if (!open) return;
    const close = () => setOpen(false);
    const onVisible = () => {
      if (document.visibilityState === "visible") close();
    };
    window.addEventListener("focus", close);
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      window.removeEventListener("focus", close);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [open]);

  return useMemo(
    () => ({ open, markOpened, markClosed }),
    [open, markOpened, markClosed],
  );
}
