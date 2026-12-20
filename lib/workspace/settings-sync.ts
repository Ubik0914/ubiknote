// Client-side helpers for the workspace-synced settings (theme, dot-dirs, search
// sort, beta). Extracted from workspace-shell.tsx (#168) so the shell and the
// useWorkspaceTheme hook can share them without an import cycle. These touch
// localStorage / document, so they only run in the browser.

import { storageKey } from "@/lib/branding";
import { NOTE_FONT_CLASS_VALUES } from "@/lib/axisnote/settings-schema";
import { syncWebFonts } from "@/lib/workspace/web-fonts";
import { photoLayer, veilColor } from "@/lib/workspace/background";

// Activate a CSS theme by swapping the `theme-<slug>` class on <html>. The
// known slugs are passed in so we only ever clear classes for installed themes.
export function applyCssTheme(name: string, slugs: string[]) {
  const el = document.documentElement;
  for (const slug of slugs) el.classList.remove(`theme-${slug}`);
  if (name && name !== "default") el.classList.add(`theme-${name}`);
}

// The non-"system" font values, as CSS class suffixes. Derived from the schema's
// VALID_NOTE_FONTS rather than restated, so adding a font is one edit (#469).
// Unlike CSS themes, which are discovered on disk, this list is fixed at build
// time, so the class list needs no runtime parameter. Shared by all three font
// settings (note/interface/code); only the class *prefix* differs.

// Activate a font by swapping the `<prefix>-<value>` class on <html>.
// "system" has no class — it's the :root default for that CSS variable.
function applyFontClass(prefix: string, name: string) {
  const el = document.documentElement;
  for (const v of NOTE_FONT_CLASS_VALUES) el.classList.remove(`${prefix}-${v}`);
  // …and a workspace font file's, whose class is not in the catalog.
  for (const c of Array.from(el.classList)) if (c.startsWith(`${prefix}-file:`)) el.classList.remove(c);
  if (name && name !== "system") el.classList.add(`${prefix}-${name}`);
  // A web font is fetched only while a class names it.
  syncWebFonts();
}

// Note body/title font (--wsd-note-font in globals.css): read view, editor,
// inline title.
export function applyNoteFont(name: string) {
  applyFontClass("wsd-font", name);
}

// App UI chrome font (--wsd-ui-font): sidebar, menus, buttons — everything
// outside note content.
export function applyInterfaceFont(name: string) {
  applyFontClass("wsd-ui", name);
}

// Code blocks / inline code / frontmatter font (--wsd-code-font). Defaults to
// the app's bundled Geist Mono, same as before this setting existed.
export function applyCodeFont(name: string) {
  applyFontClass("wsd-code", name);
}

// Note body/editor font size in pixels (--wsd-note-font-size).
export function applyNoteFontSize(px: number) {
  document.documentElement.style.setProperty("--wsd-note-font-size", `${px}px`);
}

// Code blocks' own line height (--wsd-code-line-height), a percentage; null
// takes it off, and code blocks follow the body's line height again.
export function applyCodeLineHeight(percent: number | null) {
  const style = document.documentElement.style;
  if (percent === null) style.removeProperty("--wsd-code-line-height");
  else style.setProperty("--wsd-code-line-height", String(percent / 100));
}

// Note body line height (--wsd-note-line-height), stored as a percentage of
// the font size and written as the ratio CSS wants.
export function applyNoteLineHeight(percent: number) {
  document.documentElement.style.setProperty(
    "--wsd-note-line-height",
    String(percent / 100),
  );
}

/**
 * The background photograph and its veil (globals.css).
 *
 * `url` null takes the attribute off again, which is what turns the whole thing
 * back into the plain page — one switch rather than two tokens left behind.
 *
 * Not applied before first paint, unlike the theme and the fonts: the photo's
 * address is derived from the workspace this page is for, and caching a
 * resolved URL in localStorage to get one frame earlier would buy a stale one.
 */
export function applyBackgroundPhoto(url: string | null, veilPercent: number) {
  const el = document.documentElement;
  if (!url) {
    el.removeAttribute("data-bg-photo");
    el.style.removeProperty("--wsd-bg-photo");
    el.style.removeProperty("--wsd-bg-veil");
    return;
  }
  el.style.setProperty("--wsd-bg-photo", photoLayer(url));
  el.style.setProperty("--wsd-bg-veil", veilColor(veilPercent));
  el.setAttribute("data-bg-photo", "");
}

// Note column max-width, as a percentage of the viewport (--wsd-note-width).
// Written in vw so it scales with the whole screen rather than the
// remaining space next to the sidebar — see the @media guard in globals.css
// that only applies it once the sidebar is pinned open (desktop widths).
export function applyNoteWidth(percent: number) {
  document.documentElement.style.setProperty("--wsd-note-width", `${percent}vw`);
}

// UI language — sets <html lang> so the browser hyphenates, spell-checks and
// reads the page out in the right language. The strings themselves come from
// the React context (components/i18n.tsx); this is only the document attribute,
// which is outside React's tree.
export function applyLanguage(locale: string) {
  document.documentElement.lang = locale;
}

// Settings here are mirrored to the workspace's `.websidian/` on every change, so
// the workspace — not localStorage — is the cross-device source of truth. To make a
// change made on one device follow the user to another, we remember the workspace
// value we last synced from under a `<key>:base` entry and compare against it:
//
//   - workspace value differs from base → it changed on another device; adopt it.
//   - workspace value equals base       → unchanged since we synced; keep this
//                                      device's value (preserves local/offline
//                                      edits that haven't been pushed yet).
//
// The effective value is written back to localStorage so the pre-paint script
// in app/layout.tsx and the next comparison stay in agreement.
export function resolveWorkspaceSynced(key: string, workspaceValue: string): string {
  const baseKey = `${key}:base`;
  const base = localStorage.getItem(baseKey);
  if (base !== workspaceValue) {
    localStorage.setItem(baseKey, workspaceValue);
    localStorage.setItem(key, workspaceValue);
    return workspaceValue;
  }
  return localStorage.getItem(key) ?? workspaceValue;
}

// Dark mode needs its own resolver: the workspace stores a base color scheme
// ("auto"|"light"|"dark"), but `websidian:theme` only ever holds a concrete
// "dark"/"light" (the pre-paint script reads it), and "auto" must defer to the
// system preference rather than pin a value.
export function resolveSyncedTheme(workspaceScheme: string, prefersDark: boolean): boolean {
  const baseKey = storageKey("theme:base");
  const base = localStorage.getItem(baseKey);
  if (base !== workspaceScheme) {
    // The workspace's scheme changed elsewhere (or this is the first load): follow it.
    localStorage.setItem(baseKey, workspaceScheme);
    if (workspaceScheme === "dark" || workspaceScheme === "light") {
      localStorage.setItem(storageKey("theme"), workspaceScheme);
      return workspaceScheme === "dark";
    }
    // "auto" — defer to the system preference and leave no pinned choice.
    localStorage.removeItem(storageKey("theme"));
    return prefersDark;
  }
  // Unchanged since we last synced — keep this device's choice.
  const stored = localStorage.getItem(storageKey("theme"));
  return stored ? stored === "dark" : prefersDark;
}
