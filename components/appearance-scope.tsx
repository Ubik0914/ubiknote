"use client";

import { usePathname } from "next/navigation";
import { useEffect } from "react";

import {
  DOCS_APPEARANCE_CLASS,
  DOCS_THEME_SLUG,
  isDocsRoute,
} from "@/lib/docs/appearance";
import { storageKey } from "@/lib/branding";
import { syncWebFonts } from "@/lib/workspace/web-fonts";

// Keeps each route's "look" (CSS color theme, note/interface/code fonts, and
// the note font-size / column-width CSS vars) correctly scoped. These all live
// on <html>, so on a client-side navigation they would otherwise linger: the
// reader's workspace theme would restyle the docs site, and the docs site's theme
// would follow you back into the workspace. Three cases — the workspace wears the
// reader's saved choices, /docs wears its own committed pair (see
// lib/docs/appearance.ts), and everything else wears the plain default. Dark
// mode is intentionally NOT handled here: it's shared app-wide (the docs site
// has its own toggle writing the same `websidian:theme`).
//
// The pre-paint script in app/layout.tsx does the same gating on a hard load;
// this handles subsequent SPA navigation.

const FONT_PREFIXES = ["wsd-font", "wsd-ui", "wsd-code"] as const;

function isWorkspaceRoute(pathname: string): boolean {
  return (
    pathname.startsWith("/workspace/") ||
    pathname === "/local" ||
    pathname.startsWith("/local/")
  );
}

// Swap the classes matching `prefix-*` on <html> for a single `prefix-value`
// (or none when value is the implicit default: "default" theme / "system" font).
function setPrefixedClass(
  el: HTMLElement,
  prefix: string,
  value: string | null,
  none: string,
) {
  for (const c of Array.from(el.classList)) {
    if (c.startsWith(`${prefix}-`)) el.classList.remove(c);
  }
  if (value && value !== none) el.classList.add(`${prefix}-${value}`);
}

function clearWorkspaceAppearance(el: HTMLElement) {
  setPrefixedClass(el, "theme", null, "default");
  for (const p of FONT_PREFIXES) setPrefixedClass(el, p, null, "system");
  el.style.removeProperty("--wsd-note-font-size");
  el.style.removeProperty("--wsd-note-line-height");
  el.style.removeProperty("--wsd-code-line-height");
  el.style.removeProperty("--wsd-note-width");
}

// The docs site's fixed look: its own theme, and the `wsd-docs` class carrying
// its typography. Nothing here reads localStorage — it's the same for everyone.
function applyDocsAppearance(el: HTMLElement) {
  clearWorkspaceAppearance(el);
  setPrefixedClass(el, "theme", DOCS_THEME_SLUG, "default");
  el.classList.add(DOCS_APPEARANCE_CLASS);
}

// Re-apply from localStorage (the same source the pre-paint reads), so returning
// to the workspace via SPA navigation restores the look without waiting for the
// workspace shell to mount.
function applyWorkspaceAppearance(el: HTMLElement) {
  setPrefixedClass(el, "theme", localStorage.getItem(storageKey("cssTheme")), "default");
  setPrefixedClass(el, "wsd-font", localStorage.getItem(storageKey("noteFont")), "system");
  setPrefixedClass(el, "wsd-ui", localStorage.getItem(storageKey("interfaceFont")), "system");
  setPrefixedClass(el, "wsd-code", localStorage.getItem(storageKey("codeFont")), "system");
  const size = localStorage.getItem(storageKey("noteFontSize"));
  if (size) el.style.setProperty("--wsd-note-font-size", `${size}px`);
  const lineHeight = localStorage.getItem(storageKey("noteLineHeight"));
  if (lineHeight) {
    el.style.setProperty("--wsd-note-line-height", String(Number(lineHeight) / 100));
  }
  const codeLineHeight = localStorage.getItem(storageKey("codeLineHeight"));
  if (codeLineHeight) {
    el.style.setProperty("--wsd-code-line-height", String(Number(codeLineHeight) / 100));
  }
  const width = localStorage.getItem(storageKey("noteWidth"));
  if (width) el.style.setProperty("--wsd-note-width", `${width}vw`);
}

export function AppearanceScope() {
  const pathname = usePathname();
  useEffect(() => {
    const el = document.documentElement;
    // The docs class is only ever wanted on docs routes; drop it up front so
    // navigating away from /docs doesn't carry the typography with it.
    el.classList.remove(DOCS_APPEARANCE_CLASS);
    if (isWorkspaceRoute(pathname)) applyWorkspaceAppearance(el);
    else if (isDocsRoute(pathname)) applyDocsAppearance(el);
    else clearWorkspaceAppearance(el);
    // Fetch the web fonts the classes now name, and drop the rest.
    syncWebFonts();
  }, [pathname]);
  return null;
}
