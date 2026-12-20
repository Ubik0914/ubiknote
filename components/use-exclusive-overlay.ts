"use client";

import { useEffect, useRef } from "react";

/**
 * One pop-up at a time.
 *
 * The side menu, search, a note's options sheet, the compose menu, the
 * workspace switcher, settings… each is a surface of its own, and two of them
 * open together used to stack — search over the side menu over a sheet, with
 * no sense of which one a tap or a swipe was for. Each registers here while it
 * is open, and opening one closes every other that is.
 *
 * For the surfaces that stand alone only. A dialog that belongs to one of them
 * (a confirmation inside settings, a menu inside the side menu) does not
 * register, or opening it would close the thing it belongs to.
 */
const open = new Map<symbol, () => void>();

export function useExclusiveOverlay(
  isOpen: boolean,
  close: () => void,
  /** Checked as it opens: whether it counts as a pop-up here at all. */
  when?: () => boolean,
): void {
  const id = useRef<symbol | null>(null);
  const closeRef = useRef(close);
  const whenRef = useRef(when);
  useEffect(() => {
    closeRef.current = close;
    whenRef.current = when;
  });

  useEffect(() => {
    if (!isOpen) return;
    if (whenRef.current && !whenRef.current()) return;
    id.current ??= Symbol("overlay");
    const self = id.current;
    for (const [other, closeOther] of [...open]) {
      if (other === self) continue;
      open.delete(other);
      closeOther();
    }
    open.set(self, () => closeRef.current());
    return () => {
      open.delete(self);
    };
  }, [isOpen]);
}
