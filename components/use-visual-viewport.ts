"use client";

import { useEffect, type RefObject } from "react";

/**
 * What is left of the screen, written onto an element as two custom
 * properties, for as long as `active`:
 *
 *  - `--wsd-vvh`: the visible height — the screen less the on-screen keyboard;
 *  - `--wsd-kb`: how far the visible area's bottom is above the layout
 *    viewport's, i.e. the keyboard (plus any scroll the browser did to show a
 *    focused field).
 *
 * A bottom sheet sits on `--wsd-kb` and is never taller than `--wsd-vvh`. Its
 * height used to be the full layout viewport less the keyboard, which is the
 * visible area only while the page has not been scrolled — iOS scrolls the
 * page up to bring a focused field into view, and the sheet's top went up
 * with it, off the screen.
 */
export function useVisualViewport(ref: RefObject<HTMLElement | null>, active: boolean): void {
  useEffect(() => {
    if (!active) return;
    const vv = window.visualViewport;
    if (!vv) return;
    const place = () => {
      const el = ref.current;
      if (!el) return;
      const kb = Math.max(0, window.innerHeight - vv.height - vv.offsetTop);
      el.style.setProperty("--wsd-kb", `${Math.round(kb)}px`);
      el.style.setProperty("--wsd-vvh", `${Math.round(vv.height)}px`);
    };
    place();
    vv.addEventListener("resize", place);
    vv.addEventListener("scroll", place);
    window.addEventListener("resize", place);
    return () => {
      vv.removeEventListener("resize", place);
      vv.removeEventListener("scroll", place);
      window.removeEventListener("resize", place);
    };
  }, [ref, active]);
}
