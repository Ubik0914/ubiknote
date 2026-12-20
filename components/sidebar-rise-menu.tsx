"use client";

import { createPortal } from "react-dom";
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
  type RefObject,
} from "react";

import { BottomSheet } from "@/components/bottom-sheet";
import { useIsPhone } from "@/components/use-is-phone";
import { useRovingFocus } from "@/components/use-roving-focus";

// Before paint, so the exiting panel is never drawn for a frame in its open
// state after `open` has already gone false.
const useBrowserLayoutEffect =
  typeof window !== "undefined" ? useLayoutEffect : useEffect;
/** Matches .wsd-rise-close / .wsd-drop-close in globals.css — move together. */
const CLOSE_MS = 150;

/**
 * The one animated popup the sidebar uses — for both the account menu at the
 * foot (grows upward, flush with the footer) and the "⋯" actions menu at the
 * top of the toolbar (grows downward, under its button). Owning the mechanics
 * in one place is what makes those two "one component": the open/close
 * transition, the body portal, click-outside, roving focus, and the clip-path
 * unroll are identical; only placement and the direction it opens from differ.
 *
 * Portaled to document.body on purpose: on a phone the sidebar is
 * `position: fixed`, which makes it a backdrop root in Chromium, and the glass
 * panel would then blur an empty backdrop instead of the page behind it.
 */
export function SidebarRiseMenu({
  open,
  setOpen,
  direction,
  getAnchorRect,
  ignoreRef,
  triggerRef,
  panelClassName = "",
  label,
  children,
}: {
  open: boolean;
  setOpen: (open: boolean) => void;
  /** "up" grows from the bottom edge; "down" from the top edge. */
  direction: "up" | "down";
  /** The box the panel is positioned against, measured live (open + resize). */
  getAnchorRect: () => DOMRect | null;
  /** Clicks inside this element don't count as "outside" (the trigger). */
  ignoreRef: RefObject<HTMLElement | null>;
  /** Focus returns here on Escape. */
  triggerRef: RefObject<HTMLElement | null>;
  panelClassName?: string;
  label?: string;
  children: ReactNode;
}) {
  const phone = useIsPhone();
  const [exiting, setExiting] = useState(false);
  const wasOpen = useRef(open);
  useBrowserLayoutEffect(() => {
    const closed = wasOpen.current && !open;
    wasOpen.current = open;
    if (!closed) return;
    setExiting(true);
    const id = setTimeout(() => setExiting(false), CLOSE_MS);
    return () => clearTimeout(id);
  }, [open]);

  const [style, setStyle] = useState<CSSProperties | null>(null);
  const listRef = useRef<HTMLDivElement>(null);

  useBrowserLayoutEffect(() => {
    if (!open) return;
    const measure = () => {
      const r = getAnchorRect();
      if (!r) return;
      setStyle(
        direction === "up"
          ? {
              // Sits directly above the anchor (bottom edge flush to the
              // anchor's top), full width, unrolling upward. The anchor — the
              // account row — stays put below it, so there is no second copy to
              // swap in and out and nothing to flicker on close.
              left: r.left,
              width: r.width,
              bottom: window.innerHeight - r.top,
            }
          : {
              // A dropdown under the trigger, right edges aligned (the "⋯" sits
              // at the end of the toolbar), with a sensible minimum width.
              right: window.innerWidth - r.right,
              top: r.bottom,
              minWidth: "13rem",
            },
      );
    };
    measure();
    window.addEventListener("resize", measure);
    return () => window.removeEventListener("resize", measure);
  }, [open, direction, getAnchorRect]);

  useEffect(() => {
    // The sheet has a scrim of its own to be tapped outside of.
    if (!open || phone) return;
    function onDown(e: MouseEvent) {
      const n = e.target as Node;
      const inTrigger = ignoreRef.current?.contains(n) ?? false;
      const inPanel = listRef.current?.contains(n) ?? false;
      if (!inTrigger && !inPanel) setOpen(false);
    }
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, [open, phone, setOpen, ignoreRef]);

  const close = useCallback(() => setOpen(false), [setOpen]);
  useRovingFocus({ open, containerRef: listRef, onClose: close, triggerRef });

  // On a phone the menu is the app's bottom sheet rather than a panel grown
  // out of its button: a thumb reaches the bottom of the screen, and every
  // other menu there is one. The sheet keeps itself up for its own exit.
  // `listRef` is on its contents, so a tap inside is not "outside".
  if (phone) {
    return (
      <BottomSheet open={open} onClose={close} label={label ?? ""} size="fit">
        <div
          ref={listRef}
          role="menu"
          aria-label={label}
          className="wsd-sheet-item min-h-0 overflow-y-auto overscroll-contain px-2 pb-4 pt-1"
        >
          {children}
        </div>
      </BottomSheet>
    );
  }

  if (!(open || exiting) || !style) return null;

  const shape =
    direction === "up"
      ? `rounded-t-xl border-b-0 ${open ? "wsd-rise-open" : "wsd-rise-close"}`
      : `rounded-xl ${open ? "wsd-drop-open" : "wsd-drop-close"}`;

  return createPortal(
    <div
      ref={listRef}
      role="menu"
      aria-label={label}
      aria-hidden={exiting || undefined}
      style={style}
      className={`wsd-glass wsd-glass-thick fixed z-[60] border py-1 ${shape} ${panelClassName}`}
    >
      {children}
    </div>,
    document.body,
  );
}
