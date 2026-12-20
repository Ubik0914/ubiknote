"use client";

import { useEffect, useRef } from "react";
import { createPortal } from "react-dom";

export function useModalFocusTrap(onClose: () => void) {
  const ref = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const focusable = el.querySelectorAll<HTMLElement>(
      'button:not([disabled]), input:not([disabled]), [tabindex]:not([tabindex="-1"])',
    );
    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    const raf = requestAnimationFrame(() => first?.focus());
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") { e.preventDefault(); onClose(); return; }
      if (e.key !== "Tab") return;
      if (e.shiftKey) {
        if (document.activeElement === first) { e.preventDefault(); last?.focus(); }
      } else {
        if (document.activeElement === last) { e.preventDefault(); first?.focus(); }
      }
    }
    document.addEventListener("keydown", onKey);
    return () => { cancelAnimationFrame(raf); document.removeEventListener("keydown", onKey); };
  }, [onClose]);
  return ref;
}

export function ModalOverlay({
  onClose,
  label,
  alert = false,
  variant = "center",
  wide = false,
  children,
}: {
  onClose: () => void;
  label?: string;
  alert?: boolean;
  /** "sheet" anchors to the bottom edge and slides up — for mobile-only
   * callers (e.g. the FAB's compose menu). "center" (default) is the usual
   * centered card. */
  variant?: "center" | "sheet";
  /** A wider card, for content that is more than a question and two buttons. */
  wide?: boolean;
  children: React.ReactNode;
}) {
  const dialogRef = useModalFocusTrap(onClose);

  if (typeof document === "undefined") return null;
  const sheet = variant === "sheet";
  return createPortal(
    <div
      className={`wsd-glass-scrim wsd-fade-in fixed inset-0 z-50 flex ${
        sheet ? "items-end justify-center" : "items-center justify-center"
      }`}
      onClick={onClose}
    >
      <div
        ref={dialogRef}
        role={alert ? "alertdialog" : "dialog"}
        aria-modal="true"
        aria-label={label}
        className={
          sheet
            ? "wsd-glass wsd-glass-thick wsd-glass-lift wsd-bottom-sheet-in w-full rounded-t-2xl border-t p-3 pb-[calc(0.75rem+var(--wsd-safe-bottom))]"
            : `wsd-glass wsd-glass-thick wsd-glass-lift wsd-pop-in rounded-xl border p-5 ${
                wide ? "max-h-[85vh] w-[min(36rem,calc(100vw-2rem))] overflow-y-auto" : "w-80"
              }`
        }
        onClick={(e) => e.stopPropagation()}
      >
        {children}
      </div>
    </div>,
    document.body,
  );
}
