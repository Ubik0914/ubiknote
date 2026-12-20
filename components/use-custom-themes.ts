"use client";

import { useEffect, useLayoutEffect, useMemo, useState } from "react";

import { subscribe } from "@/lib/workspace/events";
import {
  customThemesFromPaths,
  isCustomThemeSlug,
  themeStylesheet,
  type CustomThemeRef,
} from "@/lib/workspace/custom-theme";
import { loadCustomTheme } from "@/lib/workspace/custom-theme-api";
import type { ThemeOption } from "@/lib/workspace/settings-types";
import { storageKey } from "@/lib/branding";

const useBrowserLayoutEffect = typeof window !== "undefined" ? useLayoutEffect : useEffect;

const STYLE_ID = "wsd-custom-themes";

function cacheKey(owner: string, repo: string, slug: string): string {
  return storageKey(`customTheme:${owner}/${repo}:${slug}`);
}

function readCache(owner: string, repo: string, slug: string): string | null {
  try {
    return localStorage.getItem(cacheKey(owner, repo, slug));
  } catch {
    return null;
  }
}

/**
 * Keep a theme's stylesheet in this browser, as the theme page does on save,
 * so it is on the page the moment it is chosen — before the vault's tree has
 * caught up with the new files.
 */
export function cacheCustomThemeCss(owner: string, repo: string, slug: string, css: string): void {
  writeCache(owner, repo, slug, css);
}

function writeCache(owner: string, repo: string, slug: string, css: string): void {
  try {
    localStorage.setItem(cacheKey(owner, repo, slug), css);
  } catch {}
}

/**
 * The workspace's own themes (`.workspace-md/themes/*`), as options for the
 * theme picker and as stylesheets on the page.
 *
 * The bundled themes are compiled into the app; these are files in the vault,
 * so their CSS is fetched — the active one always, every one while the picker
 * is open (`loadAll`), so hovering one previews it. What is put on the page is
 * rebuilt from the parsed colours (lib/workspace/custom-theme.ts), and kept in
 * this browser so the next visit paints in the theme from the first frame
 * rather than flashing the default first.
 */
export function useCustomThemes({
  owner,
  repo,
  gitRef,
  paths,
  activeSlug,
  loadAll,
}: {
  owner: string;
  repo: string;
  gitRef: string;
  paths: readonly string[];
  activeSlug: string;
  loadAll: boolean;
}): { options: ThemeOption[]; refs: CustomThemeRef[] } {
  const refs = useMemo(() => customThemesFromPaths(paths), [paths]);
  const [styles, setStyles] = useState<Record<string, string>>({});
  // Bumped when a theme is saved, so the next fetch is a fresh one.
  const [revision, setRevision] = useState(0);

  // The active theme from this browser's copy, before the first paint.
  useBrowserLayoutEffect(() => {
    if (!isCustomThemeSlug(activeSlug)) return;
    const cached = readCache(owner, repo, activeSlug);
    if (cached) setStyles((prev) => (prev[activeSlug] ? prev : { ...prev, [activeSlug]: cached }));
  }, [owner, repo, activeSlug]);

  // Then from the vault: the active one, and the rest while the picker is open.
  useEffect(() => {
    const wanted = refs.filter((r) => loadAll || r.slug === activeSlug);
    if (wanted.length === 0) return;
    let alive = true;
    for (const ref of wanted) {
      void loadCustomTheme(owner, repo, gitRef, ref.dir).then((theme) => {
        if (!alive || !theme) return;
        const css = themeStylesheet(ref.slug, theme.variables);
        setStyles((prev) => (prev[ref.slug] === css ? prev : { ...prev, [ref.slug]: css }));
        writeCache(owner, repo, ref.slug, css);
      });
    }
    return () => {
      alive = false;
    };
  }, [owner, repo, gitRef, refs, activeSlug, loadAll, revision]);

  // Saved on the theme page: take its stylesheet at once from the copy the
  // page kept, then re-read the vault's.
  useEffect(
    () =>
      subscribe("custom-theme-saved", ({ slug }) => {
        const cached = readCache(owner, repo, slug);
        if (cached) setStyles((prev) => ({ ...prev, [slug]: cached }));
        setRevision((r) => r + 1);
      }),
    [owner, repo],
  );

  // One <style> for all of them.
  useBrowserLayoutEffect(() => {
    let el = document.getElementById(STYLE_ID) as HTMLStyleElement | null;
    if (!el) {
      el = document.createElement("style");
      el.id = STYLE_ID;
      document.head.appendChild(el);
    }
    el.textContent = Object.values(styles).join("\n");
  }, [styles]);

  const options = useMemo<ThemeOption[]>(
    () => refs.map((r) => ({ value: r.slug, label: r.label })),
    [refs],
  );
  return { options, refs };
}
