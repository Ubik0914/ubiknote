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
import { shiftTab } from "@/components/pane-motion";
import { useInstalledDesktop } from "@/components/use-installed-desktop";
import { CloseIcon } from "@/components/workspace-icons";
import { MAIN_PANE, noteDrag, setNoteDrag, subscribeNoteDrag } from "@/lib/workspace/note-panes";
import {
  moveTabs,
  parseTabs,
  readTabsRaw,
  setTabCommands,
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
  /** The pane these are the tabs of, once the window is split
   * (components/note-panes.tsx); null while the note is the page. */
  pane?: {
    id: string;
    /** What stands for the repo's name in the record of its tabs. */
    slot: string;
    active: boolean;
    /** Show a note there, or the home for null. */
    follow: (path: string | null) => void;
    /** Close the pane; null for the only one. */
    close: (() => void) | null;
  } | null;
};

// Closed tabs and where they stood, the latest last, for as long as the window
// is open: by workspace, so what was closed in one is not reopened in another.
const closedIn = new Map<string, { path: string; at: number }[]>();

/**
 * The open notes as tabs along the top of the window, in the installed desktop
 * app only (lib/workspace/note-tabs.ts). In the strip beside the window's own
 * buttons where there is one, and as a bar of its own where the app has an
 * ordinary title bar: see .wsd-note-tabs in app/globals.css.
 */
export function NoteTabs(props: Props) {
  const installed = useInstalledDesktop();
  // Keyed: each list of tabs has a strip of its own.
  const key = `${props.owner}/${props.pane?.slot ?? props.repo}`;
  return installed || props.pane ? <Tabs key={key} {...props} /> : null;
}

function Tabs({ owner, repo, activePath, paths, left, onNavigate, pane = null }: Props) {
  const t = useT();
  const slot = pane?.slot ?? repo;
  const closed = (): { path: string; at: number }[] => {
    const key = `${owner}/${repo}`;
    if (!closedIn.has(key)) closedIn.set(key, []);
    return closedIn.get(key)!;
  };
  const raw = useSyncExternalStore(
    subscribeTabs,
    () => readTabsRaw(owner, slot),
    () => "",
  );
  const known = useMemo(() => (paths === null ? null : new Set(paths)), [paths]);
  const tabs = useMemo(
    () => visibleTabs(parseTabs(raw), known, activePath),
    [raw, known, activePath],
  );

  // The tab being closed while its note is on screen, and where that leads. It
  // goes once the address has changed: a note with edits that cannot be saved
  // asks first, and staying there keeps its tab.
  const closing = useRef<{ path: string; to: string | null } | null>(null);
  const previous = useRef<string | null>(null);
  const remove = (list: string[], path: string) => {
    const at = list.indexOf(path);
    if (at < 0) return list;
    closed().push({ path, at });
    return list.filter((p) => p !== path);
  };
  useEffect(() => {
    const left = closing.current;
    closing.current = null;
    updateTabs(owner, slot, (list) => {
      const next = activePath === null ? list : withTab(list, activePath, previous.current);
      return left && left.to === activePath ? remove(next, left.path) : next;
    });
    previous.current = activePath;
    // The last tab of a pane takes the pane with it.
    if (left && left.to === null && activePath === null) pane?.close?.();
    // `pane` and `remove` are new on every render; only the address asks.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [owner, slot, activePath]);

  // A note or folder moved takes its tab along; a move that failed comes back.
  useEffect(() => {
    const moves = new Map<number, TreeChange[]>();
    return subscribeTreeChanges({
      begin: (change) => {
        if (change.owner !== owner || change.repo !== repo) return;
        if (!change.changes.some((c) => c.kind === "move")) return;
        moves.set(change.id, change.changes);
        updateTabs(owner, slot, (list) => moveTabs(list, change.changes));
        // Once for all the strips there are: a second time changes nothing.
        for (const tab of closedIn.get(`${owner}/${repo}`) ?? []) {
          tab.path = moveTabs([tab.path], change.changes)[0];
        }
      },
      landed: (id) => void moves.delete(id),
      failed: (id) => {
        const back = (moves.get(id) ?? [])
          .flatMap((c) => (c.kind === "move" ? [{ kind: "move" as const, from: c.to, to: c.from }] : []))
          .reverse();
        moves.delete(id);
        updateTabs(owner, slot, (list) => moveTabs(list, back));
      },
    });
  }, [owner, repo, slot]);

  // The strip's height is the page's top inset (--wsd-titlebar-h).
  const shown = tabs.length > 0;
  const inPane = pane !== null;
  useLayoutEffect(() => {
    if (!shown || inPane) return;
    document.documentElement.setAttribute("data-note-tabs", "");
    return () => document.documentElement.removeAttribute("data-note-tabs");
  }, [shown, inPane]);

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

  // One opened, closed or put elsewhere: the others make room, or close up.
  const stood = useRef<Map<string, number> | null>(null);
  useLayoutEffect(() => {
    const before = stood.current;
    const now = new Map<string, number>();
    for (const a of stripRef.current?.querySelectorAll<HTMLElement>("a[data-tab]") ?? []) {
      const el = a.parentElement!;
      const path = a.dataset.tab!;
      now.set(path, el.offsetLeft);
      const was = before?.get(path);
      if (before && was !== el.offsetLeft) shiftTab(el, was === undefined ? null : was - el.offsetLeft);
    }
    stood.current = now;
  }, [tabs]);
  const dragging = useSyncExternalStore(subscribeNoteDrag, noteDrag, () => null);

  // Followed as a link, not pushed: the note view watches for links to save
  // what is being written before it is left (components/note-view.tsx).
  function follow(path: string | null) {
    if (pane) pane.follow(path);
    else (path === null ? homeRef.current : linkOf(path))?.click();
  }

  function close(path: string) {
    if (path !== activePath) {
      updateTabs(owner, slot, (list) => remove(list, path));
      return;
    }
    const to = tabAfterClosing(tabs, path);
    closing.current = { path, to };
    follow(to);
  }

  function reopen() {
    for (let last = closed().pop(); last; last = closed().pop()) {
      const { path, at } = last;
      // Opened again since, or its note is gone: the one closed before it.
      if (tabs.includes(path) || (known !== null && !known.has(path))) continue;
      closing.current = null;
      // Drawn now, so that there is a link to follow.
      flushSync(() => updateTabs(owner, slot, (list) => withTabAt(list, path, at)));
      follow(path);
      return;
    }
  }

  // Where the keys last went, until the address says so: pressed twice quickly
  // they go two tabs along.
  const heading = useRef<{ to: string } | null>(null);
  useEffect(() => {
    heading.current = null;
  }, [activePath]);
  const commands = pane?.active ?? true;
  useEffect(() => {
    if (!commands) return;
    setTabCommands((command) => {
      if (command === "new") return true;
      if (command === "reopen") {
        reopen();
        return true;
      }
      if (command === "close" && tabs.length === 0 && pane?.close) {
        pane.close();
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
        follow(to);
      }
      return true;
    });
    return () => setTabCommands(null);
  });

  if (!shown) return null;
  return (
    <nav ref={stripRef} aria-label={t("tabs.label")} className="wsd-note-tabs" data-strip={pane ? undefined : MAIN_PANE} data-in-pane={pane ? "" : undefined} style={{ "--tabs-from": `${left}px` } as CSSProperties}>
      <Link ref={homeRef} href={workspaceRootHref(owner, repo)} onClick={onNavigate} hidden tabIndex={-1} />
      {tabs.map((path) => {
        const active = path === activePath;
        const name = baseName(path);
        return (
          <div
            key={path}
            className="wsd-note-tab"
            data-active={active || undefined}
            data-dragging={(dragging?.path === path && dragging.from === (pane?.id ?? MAIN_PANE)) || undefined}
            draggable
            onDragStart={(e) => {
              e.dataTransfer.effectAllowed = "move";
              // Shown a moment later: the page changing under the pointer
              // as it starts calls the drag off.
              setTimeout(() => setNoteDrag({ path, from: pane?.id ?? MAIN_PANE }), 0);
            }}
            onDragEnd={() => setTimeout(() => setNoteDrag(null), 0)}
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
              title={path}
              aria-current={active ? "page" : undefined}
              onClick={(e) => {
                // Chosen by hand, so an earlier close that was called off at
                // the question about unsaved edits no longer stands.
                if (e.nativeEvent.isTrusted) closing.current = null;
                if (pane && !e.metaKey && !e.ctrlKey && !e.shiftKey) {
                  e.preventDefault();
                  pane.follow(path);
                  return;
                }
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
