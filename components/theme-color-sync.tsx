"use client";

import { useEffect } from "react";

const TRANSPARENT = /^rgba\(\s*0,\s*0,\s*0,\s*0\s*\)$|^transparent$/;

/**
 * The page's effective background: what the system bars should match. The
 * shell paints `body` with `--background` (light, dark, or whatever the active
 * CSS theme overrides it to); the docs site paints `html` instead, so fall
 * back to that before giving up.
 */
function effectiveBackground(): string | null {
  for (const el of [document.body, document.documentElement]) {
    const color = getComputedStyle(el).backgroundColor;
    if (color && !TRANSPARENT.test(color)) return color;
  }
  return null;
}

/** The part of the Window Controls Overlay API this file uses. */
type ControlsOverlay = EventTarget & {
  visible: boolean;
  getTitlebarAreaRect(): DOMRect;
};

function controlsOverlay(): ControlsOverlay | null {
  if (typeof navigator === "undefined") return null;
  return (navigator as Navigator & { windowControlsOverlay?: ControlsOverlay })
    .windowControlsOverlay ?? null;
}

/** True on a Mac, where the window's own buttons sit top-left. */
function buttonsOnLeft(): boolean {
  const nav = navigator as Navigator & { userAgentData?: { platform?: string } };
  const platform = nav.userAgentData?.platform || nav.platform || "";
  return /mac/i.test(platform);
}

/** The first colour a `background-image` gradient names, or null. */
function firstGradientColor(image: string): string | null {
  if (!image || image === "none") return null;
  const m = /(rgba?\([^)]*\)|color\([^)]*\)|oklch\([^)]*\)|#[0-9a-f]{3,8})/i.exec(image);
  return m ? m[1] : null;
}

/** The `brightness()` a `backdrop-filter` applies, or 1. */
function backdropBrightness(el: Element): number {
  const style = getComputedStyle(el) as CSSStyleDeclaration & { webkitBackdropFilter?: string };
  const filter = style.backdropFilter || style.webkitBackdropFilter || "";
  const m = /brightness\(\s*([\d.]+)(%?)\s*\)/.exec(filter);
  if (!m) return 1;
  const v = Number.parseFloat(m[1]);
  return Number.isFinite(v) ? (m[2] ? v / 100 : v) : 1;
}

/**
 * What is painted under the window's own buttons, when the installed app runs
 * without a title bar (app/manifest.ts, `window-controls-overlay`).
 *
 * The browser fills the box behind those buttons with `theme-color`. Set to
 * the page's background that box was a black slab on top of a grey sidebar,
 * because the page's background is not what is under the buttons — on a Mac
 * they sit top-left, over the sidebar. So in that mode the colour is read from
 * the spot itself: the element there, and every layer between it and the page,
 * flattened into one opaque colour.
 *
 * Which spot: under the window's buttons, by platform. It used to be whichever
 * side of the free strip was wider — but Chrome keeps a strip of its own on
 * the right for the app's menu, and when that was the wider one the colour was
 * read from over the note, so the box behind the Mac's buttons came out the
 * note's black against the sidebar.
 *
 * And what is there, as it is drawn: the sidebar is glass, so the page behind
 * it is dimmed by its `backdrop-filter` before its tint goes on, and the light
 * raking across its top-left corner is a gradient in `background-image`. Both
 * are counted; the gradient by its first stop, which is the corner the Mac's
 * buttons sit in.
 */
function colorUnderControls(overlay: ControlsOverlay): string | null {
  const area = overlay.getTitlebarAreaRect();
  const leftGap = area.x;
  const rightGap = window.innerWidth - (area.x + area.width);
  const left = buttonsOnLeft() ? leftGap > 0 : !(rightGap > 0) && leftGap > 0;
  if (!left && rightGap <= 0) return null;
  const x = left ? leftGap / 2 : area.x + area.width + rightGap / 2;
  const y = Math.max(1, area.height / 2);

  // Outermost first: the order the layers are drawn in.
  const chain: Element[] = [];
  for (let el = document.elementFromPoint(x, y); el; el = el.parentElement) chain.unshift(el);
  const ground = effectiveBackground();
  if (chain.length === 0) return ground;

  // Flattened on a single pixel: the canvas understands every colour syntax
  // getComputedStyle can hand back (oklch, color-mix results, …), which is
  // more than a hand-written parser would.
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 1;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) return ground;
  const paint = (color: string) => {
    ctx.fillStyle = color;
    ctx.fillRect(0, 0, 1, 1);
  };
  paint(ground ?? "#000");
  for (const el of chain) {
    const style = getComputedStyle(el);
    const bright = backdropBrightness(el);
    if (bright !== 1) {
      const [r, g, b] = ctx.getImageData(0, 0, 1, 1).data;
      const k = (v: number) => Math.min(255, Math.round(v * bright));
      paint(`rgb(${k(r)}, ${k(g)}, ${k(b)})`);
    }
    const color = style.backgroundColor;
    if (color && !TRANSPARENT.test(color)) paint(color);
    const sheen = firstGradientColor(style.backgroundImage);
    if (sheen) paint(sheen);
  }
  const [r, g, b] = ctx.getImageData(0, 0, 1, 1).data;
  return `rgb(${r}, ${g}, ${b})`;
}

function sync() {
  const overlay = controlsOverlay();
  const color =
    (overlay?.visible ? colorUnderControls(overlay) : null) ?? effectiveBackground();
  if (color) {
    // Every theme-color meta, media-qualified or not: the browser picks the
    // first one whose media matches, so they all have to carry the same value
    // for the app's own theme to win over the OS scheme.
    for (const meta of document.querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]')) {
      if (meta.content !== color) meta.content = color;
    }
  }
  // Native form controls and scrollbars follow the app's theme too, not the
  // OS scheme — a light OS with the app switched to dark should not get white
  // scrollbars and selects.
  const scheme = document.documentElement.classList.contains("dark") ? "dark" : "light";
  if (document.documentElement.style.colorScheme !== scheme) {
    document.documentElement.style.colorScheme = scheme;
  }
}

/**
 * Keeps the installed-PWA system bars (Android status/navigation bar, and the
 * area behind iOS's translucent status bar and home indicator) matched to the
 * app's actual background, not just the OS light/dark setting.
 *
 * The static `theme-color` metas from the layout's `viewport` export only
 * follow `prefers-color-scheme`; the app's own theme toggle and its CSS
 * themes change the background without changing the OS scheme, so those metas
 * are re-pointed here whenever the effective background could have changed:
 * on mount, on any attribute change to `<html>` (the `dark` class, inline
 * styles), on stylesheet changes in `<head>` (a swapped CSS theme, including
 * once its file finishes loading), and on OS scheme changes. Renders nothing.
 */
export function ThemeColorSync() {
  useEffect(() => {
    let frame = 0;
    const schedule = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(sync);
    };
    schedule();

    const htmlObserver = new MutationObserver(schedule);
    htmlObserver.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["class", "style", "data-theme"],
    });
    const headObserver = new MutationObserver(schedule);
    headObserver.observe(document.head, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ["href", "media", "disabled"],
    });
    const scheme = window.matchMedia("(prefers-color-scheme: dark)");
    scheme.addEventListener("change", schedule);
    // A swapped theme stylesheet only changes colors once it has loaded.
    document.head.addEventListener("load", schedule, true);

    // Without a title bar, the colour follows what is under the window's
    // buttons, and that changes with more than the theme: the sidebar opening
    // and closing, the window being resized, the title bar being switched
    // back on. The body is watched only while the overlay is showing, and
    // edits inside a note — the editor rewrites its own classes on every
    // keystroke — are ignored, since nothing there reaches the window's top
    // corner.
    const overlay = controlsOverlay();
    const bodyObserver = new MutationObserver((records) => {
      if (records.every((r) => (r.target as Element).closest?.(".cm-editor, .websidian-prose"))) return;
      schedule();
    });
    const watchBody = () => {
      bodyObserver.disconnect();
      if (!overlay?.visible) return;
      bodyObserver.observe(document.body, {
        subtree: true,
        childList: true,
        attributes: true,
        attributeFilter: ["class", "style"],
      });
    };
    const onGeometry = () => {
      watchBody();
      schedule();
    };
    watchBody();
    overlay?.addEventListener("geometrychange", onGeometry);
    window.addEventListener("resize", schedule);

    return () => {
      bodyObserver.disconnect();
      overlay?.removeEventListener("geometrychange", onGeometry);
      window.removeEventListener("resize", schedule);
      cancelAnimationFrame(frame);
      htmlObserver.disconnect();
      headObserver.disconnect();
      scheme.removeEventListener("change", schedule);
      document.head.removeEventListener("load", schedule, true);
    };
  }, []);
  return null;
}
