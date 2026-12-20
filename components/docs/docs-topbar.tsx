"use client";

import Image from "next/image";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { flushSync } from "react-dom";

import type { DocsNavPage } from "@/components/docs/docs-sidebar";
import { useDocsNav } from "@/components/docs/docs-nav-context";
import { MorphingHamburgerIcon } from "@/components/workspace-icons";
import { BRAND, storageKey } from "@/lib/branding";

/**
 * The docs site's top bar, kept deliberately spare: brand, quick-search, and
 * the light/dark toggle. Navigation lives entirely in the left rail, which is
 * built from each page's Markdown metadata — nothing to duplicate up here.
 * Fixed to the top; the sidebar and TOC offset themselves below it. A thin bar
 * along its bottom edge fills as the page is read (`.wsd-docs-progress`).
 */
export function DocsTopbar({ pages }: { pages: DocsNavPage[] }) {
  return (
    <header className="wsd-glass wsd-glass-thick wsd-glass-edge-bottom sticky top-0 z-30 h-[var(--wsd-docs-top)] border-b">
      {/* The strip above is padding, so the bar's own row stays 3.5rem and
          the window's buttons float over empty bar rather than over these. */}
      <div aria-hidden className="wsd-docs-progress" />
      <div className="mx-auto flex h-full w-full max-w-[100rem] items-center gap-3 px-4 pt-[var(--wsd-top-edge)] md:gap-4">
        <SidebarToggle />
        <Link href="/docs" className="flex shrink-0 items-center gap-2">
          {/* The mark itself, not a glyph in the accent colour. It is the
              icon the app ships — one artwork behind the tab, the home
              screen and this — so it is served from the same file rather
              than drawn a second time in SVG and left to drift from it.

              Its own ground is black and square, so it is rounded here to
              sit as a tile beside the word, the way the same artwork does
              on a home screen. The source is the 192px icon and Next serves
              the 24px box what it needs for the screen it is on. */}
          {/* The browser icon: the character on its rounded tile
              (tools/logo/render.mjs). The character is white, so it needs the
              tile behind it on a light bar; the rounded corners keep it an
              app icon rather than a black card. */}
          <Image
            src="/icon.png"
            alt=""
            width={24}
            height={24}
            priority
            className="h-6 w-6 shrink-0"
          />
          {/* Brand text is dropped on phones to leave room for the controls. */}
          <span className="hidden font-semibold tracking-tight sm:inline">
            {BRAND.docsName}
          </span>
        </Link>

        <DocsSearch pages={pages} />

        <div className="ml-auto flex items-center gap-1">
          <ThemeToggle />
        </div>
      </div>
    </header>
  );
}

/* --------------------------- Sidebar toggle ----------------------- */

// Mobile-only hamburger that opens the sidebar drawer — same affordance as the
// main app's header. Hidden on desktop, where the rail is always in view.
function SidebarToggle() {
  const { open, setOpen } = useDocsNav();
  return (
    <button
      type="button"
      onClick={() => setOpen((v) => !v)}
      aria-label={open ? "Close navigation" : "Open navigation"}
      aria-expanded={open}
      className="-ml-1 shrink-0 rounded-md p-2 text-ink-muted transition hover:bg-fill hover:text-ink md:hidden"
    >
      <MorphingHamburgerIcon open={open} />
    </button>
  );
}

/* ----------------------------- Search ----------------------------- */

function DocsSearch({ pages }: { pages: DocsNavPage[] }) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [highlight, setHighlight] = useState(0);
  const router = useRouter();
  const inputRef = useRef<HTMLInputElement>(null);
  const rootRef = useRef<HTMLDivElement>(null);

  function openSearch() {
    setQuery("");
    setHighlight(0);
    setOpen(true);
    queueMicrotask(() => inputRef.current?.focus());
  }

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        openSearch();
      }
    }
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);

  useEffect(() => {
    if (!open) return;
    function onPointerDown(e: PointerEvent) {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    }
    document.addEventListener("pointerdown", onPointerDown);
    return () => document.removeEventListener("pointerdown", onPointerDown);
  }, [open]);

  const results = query
    ? pages.filter((p) => p.title.toLowerCase().includes(query.toLowerCase()))
    : pages;

  function go(page: DocsNavPage | undefined) {
    if (!page) return;
    setOpen(false);
    router.push(`/docs/${page.slug}`);
  }

  return (
    <div ref={rootRef} className="relative w-auto sm:w-full sm:max-w-xs">
      {/* Collapses to an icon button on phones, expands to the labelled bar
          from the sm breakpoint up, so the header always fits the width. */}
      <button
        type="button"
        onClick={openSearch}
        aria-label="Search"
        className="flex items-center justify-center gap-2 rounded-lg border border-line bg-zinc-50 p-2 text-sm text-ink-quiet transition hover:bg-fill sm:w-full sm:justify-start sm:px-3 sm:py-1.5 dark:bg-zinc-900"
      >
        <SearchIcon className="h-4 w-4" />
        <span className="hidden flex-1 text-left sm:block">Search</span>
        <kbd className="hidden rounded border border-line-strong px-1 text-xs text-ink-quiet sm:inline">
          ⌘K
        </kbd>
      </button>
      {open && (
        <div className="wsd-docs-pop fixed inset-x-3 top-[var(--wsd-docs-top)] z-40 overflow-hidden rounded-lg border border-line bg-surface shadow-xl sm:absolute sm:inset-x-auto sm:left-0 sm:top-full sm:mt-1 sm:w-80">
          <input
            ref={inputRef}
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setHighlight(0);
            }}
            onKeyDown={(e) => {
              if (e.key === "ArrowDown") {
                e.preventDefault();
                setHighlight((h) => Math.min(results.length - 1, h + 1));
              } else if (e.key === "ArrowUp") {
                e.preventDefault();
                setHighlight((h) => Math.max(0, h - 1));
              } else if (e.key === "Enter") {
                e.preventDefault();
                go(results[highlight]);
              } else if (e.key === "Escape") {
                setOpen(false);
              }
            }}
            placeholder="ドキュメントを検索…"
            className="w-full border-b border-line bg-transparent px-3 py-2.5 text-sm outline-none"
          />
          <ul className="max-h-72 overflow-y-auto py-1">
            {results.length === 0 && (
              <li className="px-3 py-2 text-sm text-ink-quiet">結果がありません</li>
            )}
            {results.map((p, i) => (
              <li key={p.slug} className="wsd-docs-stagger" style={{ "--i": Math.min(i, 12) } as React.CSSProperties}>
                <button
                  type="button"
                  onMouseEnter={() => setHighlight(i)}
                  onClick={() => go(p)}
                  className={`block w-full px-3 py-2 text-left text-sm transition-colors duration-150 ${
                    i === highlight
                      ? "bg-blue-50 text-blue-700 dark:bg-blue-950/40 dark:text-blue-300"
                      : "text-ink-soft"
                  }`}
                >
                  {p.title}
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

/* ------------------------- Theme toggle --------------------------- */

// A tiny store so the toggle button re-renders when it flips `.dark`. The class
// is only changed here (and by the pre-paint script before hydration), so a
// manual notify on toggle is enough — no MutationObserver needed.
const themeListeners = new Set<() => void>();
function subscribeTheme(cb: () => void): () => void {
  themeListeners.add(cb);
  return () => themeListeners.delete(cb);
}

function ThemeToggle() {
  // Read the live `.dark` class via an external store so there's no
  // setState-in-effect; toggling mutates the class and notifies subscribers,
  // which re-renders the icon. Server snapshot is light to match first paint.
  const dark = useSyncExternalStore(
    subscribeTheme,
    () => document.documentElement.classList.contains("dark"),
    () => false,
  );

  function apply() {
    const next = !document.documentElement.classList.contains("dark");
    document.documentElement.classList.toggle("dark", next);
    try {
      localStorage.setItem(storageKey("theme"), next ? "dark" : "light");
    } catch {
      // ignore private-mode storage errors
    }
    themeListeners.forEach((fn) => fn());
  }

  // The new theme spreads out from the button as a growing circle: a view
  // transition snapshots the page, the class flips, and the new snapshot is
  // revealed through a clip-path. Without view transitions, or with reduced
  // motion, the theme just changes.
  function toggle(e: React.MouseEvent<HTMLButtonElement>) {
    const root = document.documentElement;
    if (
      typeof document.startViewTransition !== "function" ||
      window.matchMedia("(prefers-reduced-motion: reduce)").matches
    ) {
      apply();
      return;
    }
    const r = e.currentTarget.getBoundingClientRect();
    const x = r.left + r.width / 2;
    const y = r.top + r.height / 2;
    const radius = Math.hypot(Math.max(x, innerWidth - x), Math.max(y, innerHeight - y));
    root.classList.add("wsd-theme-vt");
    const t = document.startViewTransition(() => flushSync(apply));
    t.ready
      .then(() =>
        root.animate(
          { clipPath: [`circle(0px at ${x}px ${y}px)`, `circle(${radius}px at ${x}px ${y}px)`] },
          { duration: 520, easing: "cubic-bezier(0.2, 0.7, 0.2, 1)", pseudoElement: "::view-transition-new(root)" },
        ),
      )
      .catch(() => {});
    t.finished.finally(() => root.classList.remove("wsd-theme-vt"));
  }

  return (
    <button
      type="button"
      onClick={toggle}
      aria-label="テーマを切り替え"
      className="flex h-8 w-8 items-center justify-center rounded-md text-ink-muted transition hover:bg-fill hover:text-ink"
    >
      <span key={dark ? "sun" : "moon"} className="wsd-docs-spin-in">
        {dark ? <SunIcon /> : <MoonIcon />}
      </span>
    </button>
  );
}

/* ------------------------------ Icons ----------------------------- */

function SearchIcon({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <circle cx="11" cy="11" r="7" />
      <path d="m21 21-4.3-4.3" />
    </svg>
  );
}
function SunIcon() {
  return (
    <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <circle cx="12" cy="12" r="4" />
      <path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" />
    </svg>
  );
}
function MoonIcon() {
  return (
    <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8Z" />
    </svg>
  );
}
