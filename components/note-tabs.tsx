"use client";

import Link from "next/link";
import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useSyncExternalStore,
  type CSSProperties,
} from "react";
import { flushSync } from "react-dom";

import { useT } from "@/components/i18n";
import { useInstalledDesktop } from "@/components/use-installed-desktop";
import { CloseIcon } from "@/components/workspace-icons";
import {
  moveTabs,
  parseTabs,
  readTabsRaw,
  setTabCommands,
  setTabsOn,
  subscribeTabs,
  tabAfterClosing,
  tabBeside,
  updateTabs,
  visibleTabs,
  withTab,
  withTabAt,
} from "@/lib/workspace/note-tabs";
import { subscribeTreeChanges, type TreeChange } from "@/lib/workspace/optimistic-tree";
import { baseName } from "@/lib/workspace/path";
import { noteHref, workspaceRootHref } from "@/lib/workspace/workspace-ref";

type Props = {
  owner: string;
  repo: string;
  /** The note on screen, or null on the home and the other pages. */
  activePath: string | null;
  /** Every file in the workspace; null while the list is not known in full. */
  paths: readonly string[] | null;
  /** Where the note's column starts, in px: the open sidebar's width. */
  left: number;
  /** A tab was followed — the same signal a row of the file tree gives. */
  onNavigate: () => void;
};

/**
 * The open notes as tabs along the top of the window, in the installed desktop
 * app only (lib/workspace/note-tabs.ts). In the strip beside the window's own
 * buttons where there is one, and as a bar of its own where the app has an
 * ordinary title bar: see .wsd-note-tabs in app/globals.css.
 */
export function NoteTabs(props: Props) {
  // Keyed: what was closed in one workspace is not reopened in another.
  return useInstalledDesktop() ? <Tabs key={`${props.owner}/${props.repo}`} {...props} /> : null;
}

function Tabs({ owner, repo, activePath, paths, left, onNavigate }: Props) {
  const t = useT();
  const raw = useSyncExternalStore(
    subscribeTabs,
    () => readTabsRaw(owner, repo),
    () => "",
  );
  const known = useMemo(() => (paths === null ? null : new Set(paths)), [paths]);
  const tabs = useMemo(
    () => visibleTabs(parseTabs(raw), known, activePath),
    [raw, known, activePath],
  );

  useEffect(() => {
    setTabsOn(true);
    return () => setTabsOn(false);
  }, []);

  // The tab being closed while its note is on screen, and where that leads. It
  // goes once the address has changed: a note with edits that cannot be saved
  // asks first, and staying there keeps its tab.
  const closing = useRef<{ path: string; to: string | null } | null>(null);
  const previous = useRef<string | null>(null);
  // Closed tabs and where they stood, the latest last, for as long as the
  // window is open.
  const closedTabs = useRef<{ path: string; at: number }[]>([]);
  const remove = (list: string[], path: string) => {
    const at = list.indexOf(path);
    if (at < 0) return list;
    closedTabs.current.push({ path, at });
    return list.filter((p) => p !== path);
  };
  useEffect(() => {
    const closed = closing.current;
    closing.current = null;
    updateTabs(owner, repo, (list) => {
      const next = activePath === null ? list : withTab(list, activePath, previous.current);
      return closed && closed.to === activePath ? remove(next, closed.path) : next;
    });
    previous.current = activePath;
  }, [owner, repo, activePath]);

  // A note or folder moved takes its tab along; a move that failed comes back.
  useEffect(() => {
    const moves = new Map<number, TreeChange[]>();
    return subscribeTreeChanges({
      begin: (change) => {
        if (change.owner !== owner || change.repo !== repo) return;
        if (!change.changes.some((c) => c.kind === "move")) return;
        moves.set(change.id, change.changes);
        updateTabs(owner, repo, (list) => moveTabs(list, change.changes));
        closedTabs.current = closedTabs.current.map(({ path, at }) => ({
          path: moveTabs([path], change.changes)[0],
          at,
        }));
      },
      landed: (id) => void moves.delete(id),
      failed: (id) => {
        const back = (moves.get(id) ?? [])
          .flatMap((c) => (c.kind === "move" ? [{ kind: "move" as const, from: c.to, to: c.from }] : []))
          .reverse();
        moves.delete(id);
        updateTabs(owner, repo, (list) => moveTabs(list, back));
      },
    });
  }, [owner, repo]);

  // The strip's height is the page's top inset (--wsd-titlebar-h).
  const shown = tabs.length > 0;
  useLayoutEffect(() => {
    if (!shown) return;
    document.documentElement.setAttribute("data-note-tabs", "");
    return () => document.documentElement.removeAttribute("data-note-tabs");
  }, [shown]);

  const stripRef = useRef<HTMLElement | null>(null);
  const homeRef = useRef<HTMLAnchorElement | null>(null);
  const linkOf = (path: string) =>
    Array.from(stripRef.current?.querySelectorAll<HTMLAnchorElement>("a[data-tab]") ?? []).find(
      (a) => a.dataset.tab === path,
    ) ?? null;

  // The open note's tab in sight: when it changes, when its tab appears, and
  // when the strip gets narrower because the sidebar opened.
  const activeShown = activePath !== null && tabs.includes(activePath);
  useEffect(() => {
    stripRef.current
      ?.querySelector("[data-active]")
      ?.scrollIntoView({ inline: "nearest", block: "nearest" });
  }, [activePath, activeShown, left]);

  function close(path: string) {
    if (path !== activePath) {
      updateTabs(owner, repo, (list) => remove(list, path));
      return;
    }
    // Followed as a link, not pushed: the note view watches for links to save
    // what is being written before it is left (components/note-view.tsx).
    const to = tabAfterClosing(tabs, path);
    closing.current = { path, to };
    (to === null ? homeRef.current : linkOf(to))?.click();
  }

  function reopen() {
    for (let last = closedTabs.current.pop(); last; last = closedTabs.current.pop()) {
      const { path, at } = last;
      // Opened again since, or its note is gone: the one closed before it.
      if (tabs.includes(path) || (known !== null && !known.has(path))) continue;
      closing.current = null;
      // Drawn now, so that there is a link to follow.
      flushSync(() => updateTabs(owner, repo, (list) => withTabAt(list, path, at)));
      linkOf(path)?.click();
      return;
    }
  }

  // Where the keys last went, until the address says so: pressed twice quickly
  // they go two tabs along.
  const heading = useRef<{ to: string } | null>(null);
  useEffect(() => {
    heading.current = null;
  }, [activePath]);
  useEffect(() => {
    setTabCommands((command) => {
      if (command === "new") return true;
      if (command === "reopen") {
        reopen();
        return true;
      }
      if (!shown) return false;
      if (command === "close") {
        if (activePath === null) return false;
        close(activePath);
        return true;
      }
      const from = heading.current?.to ?? activePath;
      const to = tabBeside(tabs, from, command === "next" ? 1 : -1);
      if (to !== null) {
        closing.current = null;
        heading.current = { to };
        linkOf(to)?.click();
      }
      return true;
    });
    return () => setTabCommands(null);
  });

  if (!shown) return null;
  return (
    <nav ref={stripRef} aria-label={t("tabs.label")} className="wsd-note-tabs" style={{ "--tabs-from": `${left}px` } as CSSProperties}>
      <Link ref={homeRef} href={workspaceRootHref(owner, repo)} onClick={onNavigate} hidden tabIndex={-1} />
      {tabs.map((path) => {
        const active = path === activePath;
        const name = baseName(path);
        return (
          <div
            key={path}
            className="wsd-note-tab"
            data-active={active || undefined}
            // The middle button closes, as it does in a browser.
            onMouseDown={(e) => {
              if (e.button === 1) e.preventDefault();
            }}
            onAuxClick={(e) => {
              if (e.button !== 1) return;
              e.preventDefault();
              close(path);
            }}
          >
            <Link
              data-tab={path}
              href={noteHref(owner, repo, path)}
              prefetch={false}
              draggable={false}
              title={path}
              aria-current={active ? "page" : undefined}
              onClick={(e) => {
                // Chosen by hand, so an earlier close that was called off at
                // the question about unsaved edits no longer stands.
                if (e.nativeEvent.isTrusted) closing.current = null;
                // A modified click opens a window of its own; this one stays.
                if (!active && !e.metaKey && !e.ctrlKey && !e.shiftKey) onNavigate();
              }}
            >
              {name}
            </Link>
            <button type="button" aria-label={t("tabs.close", { name })} onClick={() => close(path)}>
              <CloseIcon />
            </button>
          </div>
        );
      })}
    </nav>
  );
}
