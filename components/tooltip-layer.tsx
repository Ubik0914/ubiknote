"use client";

// One tooltip for every button in the app.
//
// Rather than a <Tooltip> wrapped around each of a couple of hundred buttons,
// this watches the document: when the pointer rests on a button — or keyboard
// focus lands on one — it shows that button's name in a small label beside it.
// The name is what the button already carries for assistive technology and
// the browser's own tooltip: `data-tooltip` if it sets one, else `title`, else
// `aria-label`. So every button that is named is covered, including ones added
// later, and a button is given a tooltip by being given a name.
//
// It is shown only where it adds something: a button whose visible text
// already says the same thing gets none. The browser's native tooltip is
// held back while this one is up (the `title` is lifted off and put back), so
// two never show at once. Touch gets none — there is no hover, and a press is
// an action, not a question.
//
// Purely visual: the name is already the button's accessible name, so the
// label is not linked to it again (that would read it out twice).

import { useEffect, useLayoutEffect, useRef, useState } from "react";

const TARGET =
  'button, [role="button"], [role="switch"], [role="tab"], [role="menuitem"], [role="menuitemcheckbox"], [role="menuitemradio"], a[aria-label], summary[aria-label], [data-tooltip]';
/** Resting this long on a button shows its tooltip. */
const SHOW_DELAY_MS = 450;
/** Moving to the next button this soon after one closed shows it at once. */
const WARM_MS = 400;
const GAP = 8;
const MARGIN = 8;

type Shown = { text: string; x: number; y: number; below: boolean; maxWidth: number };

/** What the tooltip says for `el`, or null when it would say nothing new. */
export function tooltipText(el: Element): string | null {
  if (el.hasAttribute("data-no-tooltip")) return null;
  const raw =
    el.getAttribute("data-tooltip") ??
    el.getAttribute("data-wsd-title") ??
    el.getAttribute("title") ??
    el.getAttribute("aria-label") ??
    labelledBy(el);
  const text = raw?.trim();
  if (!text) return null;
  // Visible text that already says it all: nothing to add. A name that is
  // the text plus more — a shortcut, a longer description — still shows.
  const visible = (el.textContent ?? "").replace(/\s+/g, " ").trim().toLowerCase();
  if (visible && visible.includes(text.toLowerCase())) return null;
  return text;
}

/** The text of the elements `aria-labelledby` points at, if any. */
function labelledBy(el: Element): string | null {
  const ids = el.getAttribute("aria-labelledby");
  if (!ids) return null;
  const text = ids
    .split(/\s+/)
    .map((id) => document.getElementById(id)?.textContent?.trim() ?? "")
    .filter(Boolean)
    .join(" ");
  return text || null;
}

export function TooltipLayer() {
  const [shown, setShown] = useState<Shown | null>(null);
  const target = useRef<Element | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const closedAt = useRef(0);

  useEffect(() => {
    const clearTimer = () => {
      if (timer.current) clearTimeout(timer.current);
      timer.current = null;
    };
    const restoreTitle = (el: Element | null) => {
      const held = el?.getAttribute("data-wsd-title");
      if (el && held !== null && held !== undefined) {
        el.setAttribute("title", held);
        el.removeAttribute("data-wsd-title");
      }
    };
    const hide = () => {
      clearTimer();
      if (target.current) {
        restoreTitle(target.current);
        target.current = null;
        closedAt.current = Date.now();
      }
      setShown(null);
    };
    const place = (el: Element, text: string) => {
      const r = el.getBoundingClientRect();
      if (r.width === 0 && r.height === 0) return;
      const vw = window.innerWidth;
      const maxWidth = Math.min(320, vw - MARGIN * 2);
      // Above unless there is no room for a line of text there.
      const below = r.top < 40;
      setShown({
        text,
        x: r.left + r.width / 2,
        y: below ? r.bottom + GAP : r.top - GAP,
        below,
        maxWidth,
      });
    };
    const begin = (el: Element, immediate: boolean) => {
      if (target.current === el) return;
      hide();
      const text = tooltipText(el);
      if (!text) return;
      target.current = el;
      // Hold the native tooltip back for as long as this one is the target.
      const title = el.getAttribute("title");
      if (title !== null) {
        el.setAttribute("data-wsd-title", title);
        el.removeAttribute("title");
      }
      const show = () => {
        if (target.current === el && el.isConnected) place(el, text);
      };
      if (immediate || Date.now() - closedAt.current < WARM_MS) show();
      else timer.current = setTimeout(show, SHOW_DELAY_MS);
    };

    const onOver = (e: PointerEvent) => {
      if (e.pointerType === "touch") return;
      const el = (e.target as Element | null)?.closest?.(TARGET) ?? null;
      if (el === target.current) return;
      if (!el) {
        hide();
        return;
      }
      begin(el, false);
    };
    const onFocus = (e: FocusEvent) => {
      const el = e.target as Element | null;
      if (!el?.matches?.(TARGET)) return;
      // Keyboard focus only: a click focuses too, and a tooltip there would
      // pop up under the pointer that just pressed.
      if (!el.matches(":focus-visible")) return;
      begin(el, true);
    };
    const onFocusOut = (e: FocusEvent) => {
      if (e.target === target.current) hide();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") hide();
    };

    document.addEventListener("pointerover", onOver, true);
    document.addEventListener("pointerdown", hide, true);
    document.addEventListener("focusin", onFocus, true);
    document.addEventListener("focusout", onFocusOut, true);
    document.addEventListener("keydown", onKey, true);
    document.addEventListener("scroll", hide, true);
    window.addEventListener("blur", hide);
    window.addEventListener("resize", hide);
    return () => {
      hide();
      document.removeEventListener("pointerover", onOver, true);
      document.removeEventListener("pointerdown", hide, true);
      document.removeEventListener("focusin", onFocus, true);
      document.removeEventListener("focusout", onFocusOut, true);
      document.removeEventListener("keydown", onKey, true);
      document.removeEventListener("scroll", hide, true);
      window.removeEventListener("blur", hide);
      window.removeEventListener("resize", hide);
    };
  }, []);

  // A button that goes away (a menu closing, a route change) takes its
  // tooltip with it.
  useEffect(() => {
    if (!shown) return;
    const check = setInterval(() => {
      if (!target.current?.isConnected) setShown(null);
    }, 250);
    return () => clearInterval(check);
  }, [shown]);

  // Kept inside the window: centred on the button, then pushed in from
  // whichever edge it would cross.
  const labelRef = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const el = labelRef.current;
    if (!el || !shown) return;
    el.style.setProperty("--wsd-tooltip-shift", "0px");
    const r = el.getBoundingClientRect();
    const vw = window.innerWidth;
    const shift = r.left < MARGIN ? MARGIN - r.left : r.right > vw - MARGIN ? vw - MARGIN - r.right : 0;
    el.style.setProperty("--wsd-tooltip-shift", `${shift}px`);
  }, [shown]);

  if (!shown) return null;
  return (
    <div
      ref={labelRef}
      role="tooltip"
      className="wsd-tooltip"
      data-below={shown.below || undefined}
      style={{ left: shown.x, top: shown.y, maxWidth: shown.maxWidth }}
    >
      {shown.text}
    </div>
  );
}
