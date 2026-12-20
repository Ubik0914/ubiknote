"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useLayoutEffect, useRef, useState } from "react";

import { useDocsNav } from "@/components/docs/docs-nav-context";

export type DocsNavSection = { slug: string; text: string };
export type DocsNavPage = { slug: string; title: string; sections?: DocsNavSection[] };
export type DocsNavGroup = { name: string; pages: DocsNavPage[] };

/**
 * Left navigation rail for the docs site, built from the grouped `docs/*.md`
 * pages. Groups render as collapsible sections; the page matching the current
 * URL is highlighted. On desktop it's a static sticky rail; on mobile it slides
 * in as an off-canvas drawer (with a backdrop), toggled from the header
 * hamburger or a swipe — mirroring the main app's sidebar.
 *
 * The page being read lists its `##` sections under it, with the section in
 * view marked as it scrolls.
 *
 * Moving between pages leaves the rail where it is. The rail never scrolls
 * itself to the new page, and the link that was clicked stays at the same
 * height on screen even though the sections listed above it change. Only the
 * first load brings the current page into view. The list ends in an empty
 * stretch, so the rail always has room to scroll.
 */
export function DocsSidebar({ groups }: { groups: DocsNavGroup[] }) {
  const { open, setOpen } = useDocsNav();
  const pathname = usePathname();
  const railRef = useRef<HTMLElement>(null);
  // The page link last clicked in the rail and where it was on screen.
  const clicked = useRef<{ href: string; top: number } | null>(null);

  // First load only: bring the page being read into the rail's view.
  useEffect(() => {
    const rail = railRef.current;
    const link = rail?.querySelector<HTMLElement>('[aria-current="page"]');
    if (!rail || !link) return;
    const top = link.getBoundingClientRect().top - rail.getBoundingClientRect().top;
    if (top > rail.clientHeight / 2) rail.scrollTop = top - 80;
  }, []);

  // After a page change from the rail, put the clicked link back where it was
  // on screen: the old page's sections close above it and the new page's open
  // below it, which would otherwise move it.
  useLayoutEffect(() => {
    const rail = railRef.current;
    const was = clicked.current;
    clicked.current = null;
    if (!rail || !was) return;
    const link = [...rail.querySelectorAll<HTMLAnchorElement>("a[href]")].find(
      (a) => a.getAttribute("href") === was.href,
    );
    if (link) rail.scrollTop += link.getBoundingClientRect().top - was.top;
  }, [pathname]);

  function rememberClick(e: React.MouseEvent) {
    const link = (e.target as Element).closest?.("a[href]");
    const href = link?.getAttribute("href");
    if (!link || !href || href.includes("#")) return;
    clicked.current = { href, top: link.getBoundingClientRect().top };
  }

  return (
    <>
      {open && (
        <div
          className="wsd-fade-in fixed inset-x-0 top-[var(--wsd-docs-top)] bottom-0 z-30 bg-black/50 md:hidden"
          onClick={() => setOpen(false)}
          aria-hidden="true"
        />
      )}
      <aside
        ref={railRef}
        onClickCapture={rememberClick}
        className={[
          "flex w-64 flex-col overflow-y-auto border-r border-line-subtle px-4 py-6",
          // Mobile: off-canvas drawer docked below the header.
          "fixed top-[var(--wsd-docs-top)] bottom-0 left-0 z-40 bg-surface-deep transition-transform duration-300 ease-out",
          open ? "translate-x-0 shadow-xl" : "-translate-x-full",
          // Desktop: static sticky rail, always visible, in the layout flow.
          "md:sticky md:top-[var(--wsd-docs-top)] md:bottom-auto md:z-auto md:h-[calc(100vh-var(--wsd-docs-top))] md:shrink-0 md:translate-x-0 md:bg-transparent md:shadow-none md:transition-none dark:md:bg-transparent",
        ].join(" ")}
      >
        <nav className="space-y-6">
          {groups.map((group) => (
            <NavGroup key={group.name || "_"} group={group} onNavigate={() => setOpen(false)} />
          ))}
        </nav>
        {/* Room below the last link, so the rail can always scroll. */}
        <div aria-hidden className="h-[50vh] shrink-0" />
      </aside>
    </>
  );
}

function NavGroup({
  group,
  onNavigate,
}: {
  group: DocsNavGroup;
  /** Close the mobile drawer once a page is chosen. */
  onNavigate: () => void;
}) {
  const pathname = usePathname();
  const holdsCurrent = group.pages.some(
    (page, i) => pathname === `/docs/${page.slug}` || (pathname === "/docs" && i === 0),
  );
  // Only the group holding the page being read starts open, so the rail shows
  // one group's pages, not every page at once. A group the reader opens or
  // closes stays that way across page changes; moving to a page in a closed
  // group opens that group (adjusting state during render, React's pattern
  // for state that follows a prop).
  const [open, setOpen] = useState(holdsCurrent);
  const [heldCurrent, setHeldCurrent] = useState(holdsCurrent);
  if (holdsCurrent !== heldCurrent) {
    setHeldCurrent(holdsCurrent);
    if (holdsCurrent) setOpen(true);
  }
  return (
    <div>
      {group.name && (
        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          aria-expanded={open}
          className="mb-1 flex w-full items-center justify-between px-2 text-xs font-semibold tracking-wide text-ink-muted uppercase"
        >
          {group.name}
          <ChevronIcon
            className={`h-3 w-3 transition-transform duration-200 ${open ? "" : "-rotate-90"}`}
          />
        </button>
      )}
      {open && (
        <ul className="wsd-docs-unfold space-y-0.5">
          {group.pages.map((page) => {
            const href = `/docs/${page.slug}`;
            const active =
              pathname === href || (pathname === "/docs" && group.pages[0] === page);
            return (
              <NavPage key={page.slug} page={page} href={href} active={active} onNavigate={onNavigate} />
            );
          })}
        </ul>
      )}
    </div>
  );
}

function NavPage({
  page,
  href,
  active,
  onNavigate,
}: {
  page: DocsNavPage;
  href: string;
  active: boolean;
  onNavigate: () => void;
}) {
  // Only the page being read lists its sections: a plain list under it,
  // nothing to open or close.
  const sections = active ? (page.sections ?? []) : [];
  const current = useSectionInView(sections);

  return (
    <li>
      <Link
        href={href}
        onClick={onNavigate}
        aria-current={active ? "page" : undefined}
        className={`wsd-docs-navlink block rounded-md px-2 py-1.5 text-sm transition ${
          active
            ? "bg-blue-50 font-medium text-blue-700 dark:bg-blue-950/40 dark:text-blue-300"
            : "text-ink-secondary hover:bg-zinc-100 hover:text-ink dark:hover:bg-zinc-800/60"
        }`}
      >
        <span className="wsd-docs-nudge">{page.title}</span>
      </Link>
      {sections.length > 0 && (
        <ul className="wsd-docs-sections mt-0.5 mb-1.5 ml-3 space-y-0.5 border-l border-line-subtle">
          {sections.map((s, i) => {
            const on = current === s.slug;
            return (
              <li key={s.slug} className="wsd-docs-stagger" style={{ "--i": i } as React.CSSProperties}>
                <Link
                  href={`${href}#${s.slug}`}
                  onClick={onNavigate}
                  aria-current={on ? "location" : undefined}
                  className={`-ml-px block border-l py-1 pr-2 pl-3 text-[13px] leading-snug transition ${
                    on
                      ? "border-blue-500 text-blue-700 dark:text-blue-300"
                      : "border-transparent text-ink-muted hover:text-ink"
                  }`}
                >
                  <span className="wsd-docs-nudge">{s.text}</span>
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </li>
  );
}

/** Which of these headings is at the top of the reading area, as the page scrolls. */
function useSectionInView(sections: DocsNavSection[]): string | null {
  const [current, setCurrent] = useState<string | null>(null);
  const key = sections.map((s) => s.slug).join("\n");
  useEffect(() => {
    const slugs = key ? key.split("\n") : [];
    const headings = slugs
      .map((slug) => document.getElementById(slug))
      .filter((el): el is HTMLElement => el !== null);
    if (headings.length === 0) return;
    // The last heading above a line a little below the top bar is the one
    // being read: a section stays current until the next one reaches it,
    // rather than only while its own heading is on screen.
    const update = () => {
      const line = 120;
      let found: string | null = null;
      for (const h of headings) {
        if (h.getBoundingClientRect().top <= line) found = h.id;
        else break;
      }
      setCurrent(found ?? headings[0].id);
    };
    const first = requestAnimationFrame(update);
    window.addEventListener("scroll", update, { passive: true });
    return () => {
      cancelAnimationFrame(first);
      window.removeEventListener("scroll", update);
    };
  }, [key]);
  return current;
}

function ChevronIcon({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      className={className}
      fill="none"
      stroke="currentColor"
      strokeWidth="2.5"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="m6 9 6 6 6-6" />
    </svg>
  );
}
