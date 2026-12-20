// Fetching the web fonts in lib/workspace/font-catalog.ts from Google Fonts —
// only the ones in use, and for the picker only the few characters it shows.
//
// A chosen font is one stylesheet link in the page's head
// (`#wsd-webfonts`), kept in step with the three font classes on <html>
// (wsd-font-*, wsd-ui-*, wsd-code-*): whatever those name is what is fetched,
// and nothing else. The first paint adds the same link from the stored
// choices (the pre-paint script in app/layout.tsx uses webFontsHrefFor too),
// so a reload does not flash the fallback for longer than the download.

import { FONT_CATALOG, fontEntry, type FontEntry } from "./font-catalog";

const API = "https://fonts.googleapis.com/css2";

/** `family=` for one font; `withWeights: false` asks for its regular weight only. */
function familyParam(google: NonNullable<FontEntry["google"]>, withWeights = true): string {
  const weights = withWeights ? google.weights : undefined;
  return `family=${google.family.replace(/ /g, "+")}${weights ? `:wght@${weights}` : ""}`;
}

/** The `family=` part for each web font value, for the pre-paint script. */
export function webFontFamilyParams(): Record<string, string> {
  const out: Record<string, string> = {};
  for (const f of FONT_CATALOG) if (f.google) out[f.value] = familyParam(f.google);
  return out;
}

/** The stylesheet that loads `values`' web fonts, or null when none is one. */
export function webFontsHrefFor(values: readonly string[]): string | null {
  const params = [...new Set(values)]
    .map((v) => fontEntry(v)?.google)
    .filter((g): g is NonNullable<FontEntry["google"]> => !!g)
    .map((g) => familyParam(g));
  return params.length ? `${API}?${params.join("&")}&display=swap` : null;
}

/**
 * Every web font at its regular weight, cut down to the characters in `text`
 * — a few kilobytes each, which is what lets the picker show all of them in
 * their own face without downloading whole Japanese fonts.
 */
export function previewFontsHref(text: string): string {
  const params = FONT_CATALOG.filter((f) => f.google).map((f) => familyParam(f.google!, false));
  const chars = [...new Set(text)].join("");
  return `${API}?${params.join("&")}&text=${encodeURIComponent(chars)}&display=swap`;
}

/** Puts a stylesheet link with this id in the head, replaces its address, or removes it. */
export function setStylesheet(id: string, href: string | null): void {
  if (typeof document === "undefined") return;
  const existing = document.getElementById(id) as HTMLLinkElement | null;
  if (!href) {
    existing?.remove();
    return;
  }
  if (existing) {
    if (existing.getAttribute("href") !== href) existing.setAttribute("href", href);
    return;
  }
  const link = document.createElement("link");
  link.id = id;
  link.rel = "stylesheet";
  link.href = href;
  document.head.append(link);
}

const FONT_CLASS = /^wsd-(?:font|ui|code)-(.+)$/;

/** Fetches whatever web fonts the font classes on <html> name, and only those. */
export function syncWebFonts(): void {
  if (typeof document === "undefined") return;
  const values: string[] = [];
  for (const c of document.documentElement.classList) {
    const m = FONT_CLASS.exec(c);
    if (m) values.push(m[1]);
  }
  setStylesheet("wsd-webfonts", webFontsHrefFor(values));
}
