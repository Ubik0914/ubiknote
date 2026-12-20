"use client";

import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";

import { readEmbeddedNote } from "@/components/note-embed";
import { blockOf } from "@/lib/markdown/block-refs";
import { parseEmbedHref, sectionOf } from "@/lib/markdown/note-embed";
import { transformWikiSyntax } from "@/lib/markdown/transform";
import { notePathFromHref } from "@/lib/workspace/workspace-ref";

/** How long the pointer rests on a link before the preview opens. */
const OPEN_AFTER_MS = 450;
/** How long it may be away (on its way into the preview) before it closes. */
const CLOSE_AFTER_MS = 250;
/** The preview shows the start of a note, not all of it. */
const MAX_LINES = 60;

const WIDTH = 420;
const MAX_HEIGHT = 340;
const GAP = 8;

type Target = { href: string; path: string; section: string; rect: DOMRect };

/**
 * Hovering a link to another note shows that note in a small card — Obsidian's
 * Page preview. For a pointer that can hover; touch screens open links as
 * before. Watches `container` for links rather than wrapping each one, so the
 * renderer needs no change.
 */
export function LinkPreview({
  container,
  owner,
  repo,
  gitRef,
  allPaths,
  render,
}: {
  container: HTMLElement | null;
  owner: string;
  repo: string;
  gitRef: string;
  allPaths: string[];
  render: (markdown: string) => ReactNode;
}) {
  const [target, setTarget] = useState<Target | null>(null);
  const [text, setText] = useState<{ href: string; markdown: string | null } | null>(null);
  const openTimer = useRef<number | null>(null);
  const closeTimer = useRef<number | null>(null);
  const cardRef = useRef<HTMLDivElement>(null);

  const clearTimers = () => {
    if (openTimer.current) window.clearTimeout(openTimer.current);
    if (closeTimer.current) window.clearTimeout(closeTimer.current);
    openTimer.current = null;
    closeTimer.current = null;
  };
  const scheduleClose = useCallback(() => {
    if (openTimer.current) window.clearTimeout(openTimer.current);
    openTimer.current = null;
    if (closeTimer.current) window.clearTimeout(closeTimer.current);
    closeTimer.current = window.setTimeout(() => setTarget(null), CLOSE_AFTER_MS);
  }, []);

  useEffect(() => {
    if (!container) return;
    if (!window.matchMedia("(hover: hover) and (pointer: fine)").matches) return;

    const linkFor = (el: EventTarget | null): HTMLAnchorElement | null => {
      if (!(el instanceof Element)) return null;
      const a = el.closest("a[href]");
      if (!(a instanceof HTMLAnchorElement)) return null;
      // Not the heading's own link icon, and not a link inside an embed's header.
      if (a.hasAttribute("data-heading-link")) return null;
      return a;
    };

    const onOver = (e: PointerEvent) => {
      const a = linkFor(e.target);
      if (!a) return;
      const href = a.getAttribute("href") ?? "";
      const { pathname, section } = parseEmbedHref(href);
      const path = notePathFromHref(owner, repo, pathname);
      if (!path) return;
      if (closeTimer.current) window.clearTimeout(closeTimer.current);
      closeTimer.current = null;
      if (openTimer.current) window.clearTimeout(openTimer.current);
      openTimer.current = window.setTimeout(() => {
        setTarget({ href, path, section, rect: a.getBoundingClientRect() });
      }, OPEN_AFTER_MS);
    };
    const onOut = (e: PointerEvent) => {
      if (!linkFor(e.target)) return;
      const to = e.relatedTarget;
      if (to instanceof Node && cardRef.current?.contains(to)) return;
      scheduleClose();
    };
    // Scrolling or clicking moves on from the link: close at once.
    const close = () => {
      clearTimers();
      setTarget(null);
    };
    container.addEventListener("pointerover", onOver);
    container.addEventListener("pointerout", onOut);
    container.addEventListener("scroll", close, { passive: true });
    container.addEventListener("click", close);
    return () => {
      container.removeEventListener("pointerover", onOver);
      container.removeEventListener("pointerout", onOut);
      container.removeEventListener("scroll", close);
      container.removeEventListener("click", close);
      clearTimers();
    };
  }, [container, owner, repo, scheduleClose]);

  // Escape closes it, like any popover.
  useEffect(() => {
    if (!target) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setTarget(null);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [target]);

  useEffect(() => {
    if (!target) return;
    let live = true;
    readEmbeddedNote(owner, repo, gitRef, target.path)
      .then((raw) => {
        if (!live) return;
        const part = !target.section
          ? raw
          : target.section.startsWith("^")
            ? blockOf(raw, target.section.slice(1)) ?? raw
            : sectionOf(raw, target.section) ?? raw;
        const lines = part.split("\n");
        const cut = lines.length > MAX_LINES ? `${lines.slice(0, MAX_LINES).join("\n")}\n\n…` : part;
        setText({
          href: target.href,
          markdown: transformWikiSyntax(cut, { owner, repo, ref: gitRef, allPaths }),
        });
      })
      .catch(() => live && setText({ href: target.href, markdown: null }));
    return () => {
      live = false;
    };
  }, [target, owner, repo, gitRef, allPaths]);

  if (!target) return null;

  // Below the link, or above it when there is no room below; inside the window.
  const r = target.rect;
  const below = window.innerHeight - r.bottom - GAP >= Math.min(MAX_HEIGHT, 200);
  const left = Math.max(GAP, Math.min(r.left, window.innerWidth - WIDTH - GAP));
  const style: React.CSSProperties = below
    ? { left, top: r.bottom + GAP }
    : { left, bottom: window.innerHeight - r.top + GAP };
  const ready = text?.href === target.href;

  return createPortal(
    <div
      ref={cardRef}
      role="dialog"
      aria-label="Note preview"
      className="wsd-glass wsd-glass-thick wsd-glass-lift wsd-link-preview fixed z-40 overflow-y-auto overscroll-contain rounded-xl border"
      style={{ ...style, width: WIDTH, maxWidth: `calc(100vw - ${GAP * 2}px)`, maxHeight: MAX_HEIGHT }}
      onPointerEnter={() => {
        if (closeTimer.current) window.clearTimeout(closeTimer.current);
        closeTimer.current = null;
      }}
      onPointerLeave={scheduleClose}
    >
      {!ready ? (
        <p className="px-4 py-3 text-xs text-ink-hint">Loading…</p>
      ) : text?.markdown === null ? (
        <p className="px-4 py-3 text-xs text-ink-hint">Couldn&apos;t load this note.</p>
      ) : (
        <div className="px-4 py-2 text-[0.85em]">{render(text!.markdown)}</div>
      )}
    </div>,
    document.body,
  );
}
