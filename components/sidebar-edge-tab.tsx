"use client";

import { useRef, useState } from "react";

/** How far a pull has to go before letting go counts as opening or shutting. */
const PULL_THRESHOLD = 36;
/** The most the tab stretches under a pull, however far the pointer goes. */
const PULL_MAX = 64;
const REST_WIDTH = 14;

/**
 * The desktop sidebar's pull: a slim glass tab on the sidebar's edge (the
 * window's, when the sidebar is shut).
 *
 * It is pressed like a button, and it can be pulled like a drawer's handle:
 * drag it out (or, open, drag it back) and it stretches after the pointer
 * with a little resistance; let go past the threshold and the sidebar
 * follows, short of it and the tab springs back. Everything it does moves:
 *
 * - arriving, it slides out of the edge;
 * - pointed at, it widens with a spring and its chevron leans the way the
 *   sidebar would go, over and over, as a hint;
 * - pressed, it gives a little;
 * - on a toggle, the chevron swings round with an overshoot and a ring of
 *   the theme's colour washes off the tab;
 * - it rides the edge at the sidebar's own speed and curve.
 *
 * All of it is turned off for `prefers-reduced-motion` (app/globals.css).
 *
 * The phone uses the same tab in place of a hamburger (`placement="mobile"`):
 * fixed to the screen's left edge, only ever opening — the drawer covers it
 * once it is out, and shuts by a swipe or a tap beside it — and stepping
 * aside, like the rest of the floating chrome, while a note is read down.
 *
 * Size and position only, never a transform on the tab itself: a transform on
 * a glass element cancels its blur. The chevron, which is not glass, turns and
 * leans by transform.
 */
export function SidebarEdgeTab({
  open,
  left,
  resizing,
  onToggle,
  openLabel,
  closeLabel,
  placement = "desktop",
  away = false,
  lit = false,
}: {
  /** The edge it sits on is lit (the resize handle is pointed at or dragged): its border takes the same colour. */
  lit?: boolean;
  /** Desktop: beside the docked sidebar. Mobile: the drawer's pull, at the screen's edge. */
  placement?: "desktop" | "mobile";
  /** Stepped aside (scrolling down a note, or covered by the open drawer). */
  away?: boolean;
  open: boolean;
  /** The edge it sits on, in px from the window's left. */
  left: number;
  /** The sidebar is being dragged wider: follow it without easing. */
  resizing: boolean;
  onToggle: () => void;
  openLabel: string;
  closeLabel: string;
}) {
  const [pull, setPull] = useState(0);
  const [pulling, setPulling] = useState(false);
  // Bumped on every toggle, to replay the ring.
  const [pulse, setPulse] = useState(0);
  const drag = useRef<{ x0: number; moved: boolean; id: number } | null>(null);
  // A click that ends a pull is not a second toggle.
  const swallowClick = useRef(false);

  const toggle = () => {
    setPulse((n) => n + 1);
    onToggle();
  };

  // Pulling the way the sidebar would move: out when shut, back in when open.
  const toward = open ? -1 : 1;

  function onPointerDown(e: React.PointerEvent<HTMLButtonElement>) {
    if (e.button !== 0) return;
    drag.current = { x0: e.clientX, moved: false, id: e.pointerId };
    e.currentTarget.setPointerCapture(e.pointerId);
  }

  function onPointerMove(e: React.PointerEvent<HTMLButtonElement>) {
    const d = drag.current;
    if (!d || e.pointerId !== d.id) return;
    const raw = (e.clientX - d.x0) * toward;
    if (!d.moved && Math.abs(raw) < 3) return;
    d.moved = true;
    setPulling(true);
    // Rubber band: easy at first, stiffer the further it goes.
    const eased = raw <= 0 ? 0 : PULL_MAX * (1 - 1 / (raw / PULL_MAX + 1));
    setPull(eased);
  }

  function onPointerUp(e: React.PointerEvent<HTMLButtonElement>) {
    const d = drag.current;
    drag.current = null;
    if (!d || e.pointerId !== d.id) return;
    if (!d.moved) return;
    swallowClick.current = true;
    const raw = (e.clientX - d.x0) * toward;
    setPulling(false);
    setPull(0);
    if (raw >= PULL_THRESHOLD) toggle();
  }

  const label = open ? closeLabel : openLabel;
  // Open, the tab hangs off the sidebar's edge into the note; pulled back in,
  // it is that same edge it stretches from — so a pull to the left grows it
  // leftward by moving its left edge, keeping its right edge where it was.
  const width = REST_WIDTH + pull;
  const shift = open ? -pull : 0;

  return (
    <div
      // At the top, level with the floating cluster on the other side of the
      // note (workspace-shell.tsx: `--wsd-top-inset + 0.75rem`), rather than
      // halfway down the window where it sat over the text being read.
      style={{ top: "calc(var(--wsd-top-inset, 0px) + 0.75rem)", left: left + shift }}
      data-away={away || undefined}
      // Desktop: above the sidebar (a flex item at z-50, which counts even
      // static) and below sheets and dialogs (z-60). Mobile: under the scrim
      // and the drawer (40 and 50), so the drawer slides out over it.
      className={`wsd-edge-tab-rail pointer-events-none ${
        placement === "mobile" ? "fixed z-30 flex md:hidden" : "absolute z-[55] hidden md:flex"
      } ${resizing || pulling ? "wsd-edge-tab-rail--still" : ""}`}
    >
      <button
        type="button"
        onClick={() => {
          if (swallowClick.current) {
            swallowClick.current = false;
            return;
          }
          toggle();
        }}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        aria-label={label}
        aria-expanded={open}
        aria-hidden={away || undefined}
        tabIndex={away ? -1 : undefined}
        title={label}
        data-open={open || undefined}
        data-pulling={pulling || undefined}
        data-lit={lit || undefined}
        style={pulling ? { width } : undefined}
        className="wsd-glass wsd-glass-lift wsd-edge-tab group pointer-events-auto relative flex items-center justify-center rounded-r-xl border border-l-0 text-ink-muted hover:text-ink"
      >
        {/* The ring a toggle sends off the tab. Keyed, so each toggle
            plays it again from the start. */}
        {pulse > 0 && <span key={pulse} aria-hidden="true" className="wsd-edge-tab-ring" />}
        {/* Turned to point where the sidebar will go; the svg inside leans
            that way on hover, in the turned frame, so it leans the right
            way whichever way it points. */}
        <span aria-hidden="true" className="wsd-edge-tab-chevron">
          <svg
            width="12"
            height="12"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.5"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <path d="m9 6 6 6-6 6" />
          </svg>
        </span>
      </button>
    </div>
  );
}
