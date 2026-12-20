"use client";

import { useEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import { createPortal } from "react-dom";

import { useSheetDrag } from "@/components/use-sheet-drag";
import { useSwipeBack } from "@/components/use-swipe-back";
import { useVisualViewport } from "@/components/use-visual-viewport";

/**
 * A sheet that rises from the bottom edge and fills the screen, full width and
 * full height, short of the top inset.
 *
 * The same motion as the search sheet (components/command-palette.tsx): up on
 * a spring, the scrim fading in behind it; away the way it came, or wherever a
 * finger drops it — dragged by its grabber, or by pulling the content down
 * once it is scrolled to the top (components/use-sheet-drag.ts). It outlives
 * `open` by its exit, so closing is seen rather than cut.
 *
 * The moving part is a wrapper with no transform at rest, and the glass is the
 * panel inside it: a transform on an ancestor would make it the backdrop root
 * and leave the blur with nothing to blur.
 */
export function BottomSheet({
  open,
  onClose,
  label,
  children,
  scrollRef,
  size = "full",
  onBack,
}: {
  open: boolean;
  onClose: () => void;
  /** The dialog's accessible name. */
  label: string;
  children: ReactNode;
  /**
   * The content's main scroller, if any. Pulling down anywhere closes the
   * sheet once every scroller under the finger is at its top.
   */
  scrollRef?: RefObject<HTMLElement | null>;
  /**
   * "full" (the default) takes the whole height; "fit" is as tall as what is
   * in it, up to the same limit — for a short menu, which would otherwise sit
   * at the bottom of a mostly empty sheet.
   */
  size?: "full" | "fit";
  /**
   * A rightward swipe across the sheet: a step back inside it, for a sheet
   * with pages. Without one the swipe closes it.
   */
  onBack?: () => void;
}) {
  const [shown, setShown] = useState(open);
  const [phase, setPhase] = useState<"enter" | "open" | "closing">("enter");
  if (open && !shown) {
    setShown(true);
    setPhase("enter");
  } else if (open && phase === "closing") {
    setPhase("open");
  } else if (!open && shown && phase !== "closing") {
    setPhase("closing");
  }

  useEffect(() => {
    if (!shown) return;
    if (phase === "enter") {
      let second = 0;
      const first = requestAnimationFrame(() => {
        second = requestAnimationFrame(() => setPhase("open"));
      });
      return () => {
        cancelAnimationFrame(first);
        cancelAnimationFrame(second);
      };
    }
    if (phase === "closing") {
      const timer = window.setTimeout(() => setShown(false), 320);
      return () => window.clearTimeout(timer);
    }
  }, [phase, shown]);

  const onCloseRef = useRef(onClose);
  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !e.defaultPrevented) {
        e.preventDefault();
        onCloseRef.current();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  const sheetRef = useRef<HTMLDivElement>(null);
  const scrimRef = useRef<HTMLDivElement>(null);
  const grabberRef = useRef<HTMLDivElement>(null);
  const fallbackList = useRef<HTMLElement | null>(null);
  useVisualViewport(sheetRef, shown);
  const drag = useSheetDrag(
    { sheet: sheetRef, scrim: scrimRef, grabber: grabberRef, list: scrollRef ?? fallbackList },
    onClose,
  );

  const swipeBack = useSwipeBack(onBack ?? onClose);

  if (!shown || typeof document === "undefined") return null;

  // Portaled to the body: opened from inside the side menu (the account menu,
  // a file's "⋯"), a `fixed` sheet would otherwise be placed against the
  // drawer — whose glass makes it the containing block — and come out drawer
  // wide and cut off at its edge.
  return createPortal(
    <>
      <div
        ref={scrimRef}
        data-phase={phase}
        className="wsd-glass-scrim wsd-search-scrim fixed inset-0 z-[60]"
        onClick={onClose}
        aria-hidden="true"
      />
      <div
        ref={sheetRef}
        data-phase={phase}
        role="dialog"
        aria-modal="true"
        aria-label={label}
        className="wsd-sheet fixed inset-x-0 z-[60]"
      >
        <div
          data-size={size}
          className="wsd-glass wsd-glass-thick wsd-glass-lift wsd-sheet-panel flex flex-col overflow-hidden rounded-t-[28px] border border-b-0"
          onClick={(e) => e.stopPropagation()}
          {...drag.list}
          onTouchStart={(e) => {
            drag.list.onTouchStart(e);
            swipeBack.onTouchStart(e);
          }}
          onTouchEnd={(e) => {
            drag.list.onTouchEnd();
            swipeBack.onTouchEnd(e);
          }}
        >
          <div
            className="flex shrink-0 cursor-grab touch-none justify-center pb-1 pt-2.5 active:cursor-grabbing"
            {...drag.grabber}
          >
            <div ref={grabberRef} aria-hidden="true" className="wsd-search-grabber h-1.5 w-10 rounded-full" />
          </div>
          {children}
        </div>
      </div>
    </>,
    document.body,
  );
}
