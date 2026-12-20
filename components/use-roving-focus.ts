"use client";

import { useEffect, type RefObject } from "react";

/**
 * Arrow-key movement inside an open popup — a menu, a listbox, a grid of icons.
 *
 * A popup that opens without taking focus can only be driven by the mouse: the
 * arrow keys have nothing to move, because focus is still back in the editor or
 * on the trigger. So this does both halves. Opening focuses an item (the one
 * marked `data-active`, else the first), and from there the arrows walk the
 * items: ↑/↓ by a row, ←/→ by one — which in a single-column menu is the same
 * thing, so both pairs work there. Home/End jump to the ends, and Escape closes
 * and hands focus back to the trigger.
 *
 * Enter and Space are deliberately absent: the items are real buttons and links,
 * and the browser already activates a focused one.
 *
 * A list wraps around its ends; a grid stops at them, because wrapping a grid
 * by one row lands you somewhere unrelated.
 */
export function useRovingFocus({
  open,
  containerRef,
  columns = 1,
  onClose,
  triggerRef,
}: {
  open: boolean;
  /** The popup. Its `a[href]` / `button` descendants are the items. */
  containerRef: RefObject<HTMLElement | null>;
  /** Items per row; 1 (the default) means a plain vertical list. */
  columns?: number;
  /** Called on Escape. Omit for popups that close some other way. */
  onClose?: () => void;
  /** Focused after Escape, so the keyboard doesn't lose its place. */
  triggerRef?: RefObject<HTMLElement | null>;
}) {
  useEffect(() => {
    if (!open) return;
    const items = () =>
      Array.from(
        containerRef.current?.querySelectorAll<HTMLElement>(
          'a[href], button:not([disabled])',
        ) ?? [],
      );

    // A frame late: the click that opened the popup is still settling, and
    // whatever handles it may pull focus back.
    const frame = requestAnimationFrame(() => {
      const all = items();
      const active = all.find((el) => el.hasAttribute("data-active"));
      (active ?? all[0])?.focus();
    });

    function onKeyDown(e: KeyboardEvent) {
      const box = containerRef.current;
      if (!box) return;
      if (e.key === "Escape" && onClose) {
        e.preventDefault();
        e.stopPropagation();
        onClose();
        triggerRef?.current?.focus();
        return;
      }
      if (!box.contains(document.activeElement)) return;
      const all = items();
      const at = all.indexOf(document.activeElement as HTMLElement);
      if (at < 0) return;
      const step =
        e.key === "ArrowDown"
          ? columns
          : e.key === "ArrowUp"
            ? -columns
            : e.key === "ArrowRight"
              ? 1
              : e.key === "ArrowLeft"
                ? -1
                : 0;
      let next: number;
      if (step !== 0) {
        next =
          columns === 1
            ? (at + step + all.length) % all.length
            : Math.max(0, Math.min(at + step, all.length - 1));
      } else if (e.key === "Home") next = 0;
      else if (e.key === "End") next = all.length - 1;
      else return;
      e.preventDefault();
      e.stopPropagation();
      all[next]?.focus();
    }

    document.addEventListener("keydown", onKeyDown, true);
    return () => {
      cancelAnimationFrame(frame);
      document.removeEventListener("keydown", onKeyDown, true);
    };
  }, [open, containerRef, columns, onClose, triggerRef]);
}
