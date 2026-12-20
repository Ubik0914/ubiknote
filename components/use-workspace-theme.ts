"use client";

import { useEffect, useLayoutEffect, useState } from "react";

import {
  applyCssTheme,
  resolveSyncedTheme,
  resolveWorkspaceSynced,
} from "@/lib/workspace/settings-sync";
import { storageKey } from "@/lib/branding";

// useLayoutEffect runs synchronously before paint, avoiding a flash of the
// wrong theme; falls back to useEffect on the server where it's a no-op.
const useBrowserLayoutEffect = typeof window !== "undefined" ? useLayoutEffect : useEffect;

/**
 * Owns the dark-mode + CSS-theme state and its <html> class application,
 * extracted from workspace-shell.tsx (#168). Persistence to the workspace stays with the
 * caller (via its own scheduleSettingsSave) so all synced settings still
 * coalesce into a single write — this hook only touches state, localStorage and
 * the document classes, exactly as the inline code did.
 */
export function useWorkspaceTheme({
  defaultBaseColorScheme,
  defaultThemeSlug,
  themeSlugs,
}: {
  defaultBaseColorScheme: string;
  defaultThemeSlug: string;
  themeSlugs: string[];
}) {
  const [isDark, setIsDark] = useState(defaultBaseColorScheme === "dark");
  const [cssTheme, setCssTheme] = useState(defaultThemeSlug);

  useBrowserLayoutEffect(() => {
    const prefersDark = window.matchMedia("(prefers-color-scheme: dark)").matches;
    const dark = resolveSyncedTheme(defaultBaseColorScheme, prefersDark);
    const css = resolveWorkspaceSynced(storageKey("cssTheme"), defaultThemeSlug);
    setIsDark(dark);
    document.documentElement.classList.toggle("dark", dark);
    setCssTheme(css);
    applyCssTheme(css, themeSlugs);
  }, [defaultBaseColorScheme, defaultThemeSlug, themeSlugs]);

  // Apply a dark-mode choice: state + <html> class + localStorage.
  const setDark = (next: boolean) => {
    setIsDark(next);
    localStorage.setItem(storageKey("theme"), next ? "dark" : "light");
    document.documentElement.classList.toggle("dark", next);
  };

  // Apply a CSS-theme choice: state + <html> theme-<slug> class + localStorage.
  const setCssThemeChoice = (name: string) => {
    setCssTheme(name);
    localStorage.setItem(storageKey("cssTheme"), name);
    applyCssTheme(name, themeSlugs);
  };

  return { isDark, cssTheme, setDark, setCssThemeChoice };
}
