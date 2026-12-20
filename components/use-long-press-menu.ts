"use client";

import { useCallback, useEffect, useRef } from "react";

// The touch route to a file tree row's actions menu: press and hold a row and
// the menu opens. Touch devices never fire drag events for a `draggable`
// element, so without a gesture of their own the rows on a phone could be
// browsed and nothing else.
//
// Holding used to be the start of a drag as well — if the finger moved after
// the menu appeared, the menu closed again and the row picked up to be dragged
// onto a folder. That is gone. Moving a note by dragging it across a tree you
// are also scrolling, on a surface with no cursor and your own finger covering
// the row, was a gesture you could enter by accident and hard to land on
// purpose. The menu's own "Move" item does the same job by naming the
// destination, so holding now means one thing: open the menu. Dragging with a
// mouse still works — a cursor makes it precise, and there it is worth having.
//
// The hold is what separates the gesture from a scroll: until it completes we
// stay out of the way entirely (no preventDefault), so the list scrolls
// normally and a flick cancels the press.

/** How long the finger must stay put before the menu opens. */
const HOLD_MS = 450;
/** Movement past this before the hold completes reads as a scroll, not a press. */
const CANCEL_MOVE_PX = 10;

type Callbacks = {
  /** The hold completed: this row's actions menu should open. */
  onMenuOpen: (path: string, isDir: boolean) => void;
};

export type LongPressMenu = {
  /** Spread onto every row that should open its menu on a hold. */
  rowProps: (
    path: string,
    isDir: boolean,
  ) => { onTouchStart: (e: React.TouchEvent) => void };
};

export function useLongPressMenu(
  enabled: boolean,
  callbacks: Callbacks,
): LongPressMenu {
  // The callbacks close over fresh state every render; route them through a ref
  // so the listeners installed on touchstart always see the current ones
  // without being torn down and rebuilt.
  const cbRef = useRef(callbacks);
  useEffect(() => {
    cbRef.current = callbacks;
  });

  const holdTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const cleanupRef = useRef<(() => void) | null>(null);
  /** The hold completed and the menu is open, with the finger still down. */
  const menuRef = useRef(false);
  const originRef = useRef<{ x: number; y: number } | null>(null);

  const teardown = useCallback(() => {
    if (holdTimer.current) clearTimeout(holdTimer.current);
    holdTimer.current = null;
    cleanupRef.current?.();
    cleanupRef.current = null;
    menuRef.current = false;
    originRef.current = null;
  }, []);

  // Drop everything if the tree unmounts mid-gesture.
  useEffect(() => teardown, [teardown]);

  const onTouchStart = useCallback(
    (e: React.TouchEvent, path: string, isDir: boolean) => {
      if (!enabled) return;
      // Multi-touch is a pinch/zoom, not a press.
      if (e.touches.length !== 1) return;
      teardown();

      const touch = e.touches[0];
      originRef.current = { x: touch.clientX, y: touch.clientY };

      const onMove = (ev: TouchEvent) => {
        const t = ev.touches[0];
        if (!t) return;

        if (menuRef.current) {
          // The menu is open under this still-down finger. Swallow the rest of
          // the stream so the list doesn't scroll away beneath it, and so the
          // sidebar's swipe and pull-to-search don't act on the same finger.
          ev.preventDefault();
          ev.stopPropagation();
          return;
        }

        const origin = originRef.current;
        const moved =
          !!origin &&
          Math.hypot(t.clientX - origin.x, t.clientY - origin.y) >
            CANCEL_MOVE_PX;
        // Still waiting on the hold. A real scroll cancels the press, and we
        // deliberately do not preventDefault here so that scroll happens.
        if (moved) teardown();
      };

      const onEnd = (ev: TouchEvent) => {
        const wasMenu = menuRef.current;
        teardown();
        if (!wasMenu) return; // a plain tap or scroll — let it through
        // Swallow the synthetic click this touch would otherwise produce:
        // lifting after the hold would navigate the row right out from under
        // the menu that just opened for it.
        ev.preventDefault();
        ev.stopPropagation();
        const swallowClick = (click: MouseEvent) => {
          click.preventDefault();
          click.stopPropagation();
        };
        document.addEventListener("click", swallowClick, {
          capture: true,
          once: true,
        });
        setTimeout(
          () => document.removeEventListener("click", swallowClick, true),
          400,
        );
      };

      // Capture phase + non-passive so preventDefault actually suppresses the
      // scroll and stopPropagation reaches ancestors before their handlers.
      const opts = { capture: true, passive: false } as const;
      document.addEventListener("touchmove", onMove, opts);
      document.addEventListener("touchend", onEnd, opts);
      document.addEventListener("touchcancel", onEnd, opts);
      cleanupRef.current = () => {
        document.removeEventListener("touchmove", onMove, true);
        document.removeEventListener("touchend", onEnd, true);
        document.removeEventListener("touchcancel", onEnd, true);
      };

      holdTimer.current = setTimeout(() => {
        menuRef.current = true;
        // A short buzz is the only signal that the hold completed — there is
        // no cursor on touch. Not available everywhere; ignore if not.
        navigator.vibrate?.(15);
        cbRef.current.onMenuOpen(path, isDir);
      }, HOLD_MS);
    },
    [enabled, teardown],
  );

  return {
    rowProps: (path: string, isDir: boolean) => ({
      onTouchStart: (e: React.TouchEvent) => onTouchStart(e, path, isDir),
    }),
  };
}
