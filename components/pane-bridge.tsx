"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";

import { leaveNote, paneHost, paneOf, setPaneFrame, wakePane } from "@/lib/workspace/pane-window";

/**
 * A pane's end of the line to its window (lib/workspace/pane-window.ts): says
 * where the pane is, and goes where the window sends it. Nothing in an
 * ordinary window.
 */
export function PaneBridge() {
  const pathname = usePathname();
  const linkRef = useRef<HTMLAnchorElement | null>(null);
  const [to, setTo] = useState<{ href: string; replace: boolean } | null>(null);

  useEffect(() => {
    if (paneOf() === null) return;
    setPaneFrame({
      go(href, replace) {
        if (href === window.location.pathname + window.location.search) return;
        // Followed as a link, like a tab: the note view saves what is being
        // written before a link is followed (components/note-view.tsx).
        flushSync(() => setTo({ href, replace }));
        linkRef.current?.click();
      },
      leave: leaveNote,
      wake: wakePane,
    });
    // Out of the workspace — the docs, the list of workspaces — is the whole
    // window's to go.
    const onClick = (e: MouseEvent) => {
      if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const a = e.target instanceof Element ? e.target.closest<HTMLAnchorElement>("a[href]") : null;
      if (!a || a.target === "_blank" || a.origin !== window.location.origin) return;
      if (/^\/(local|workspace)(\/|$)/.test(a.pathname)) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      void leaveNote().then(() => window.parent.location.assign(a.href));
    };
    window.addEventListener("click", onClick, true);
    return () => {
      setPaneFrame(null);
      window.removeEventListener("click", onClick, true);
    };
  }, []);

  useEffect(() => {
    const pane = paneOf();
    if (pane === null) return;
    paneHost()?.report(pane, pathname);
    // A note says so itself, once it is drawn (components/note-view.tsx).
    if (!pathname.includes("/note/")) paneHost()?.ready(pane);
  }, [pathname]);

  return to && <Link ref={linkRef} href={to.href} replace={to.replace} prefetch={false} hidden tabIndex={-1} />;
}
