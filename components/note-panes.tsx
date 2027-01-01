"use client";

import { usePathname, useRouter, useSearchParams } from "next/navigation";
import {
  Suspense,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type CSSProperties,
  type DragEvent,
  type PointerEvent as ReactPointerEvent,
  type RefObject,
} from "react";
import { flushSync } from "react-dom";

import { useT } from "@/components/i18n";
import { NoteTabs } from "@/components/note-tabs";
import { appear, enter, glide } from "@/components/pane-motion";
import { useToast } from "@/components/toast";
import { useInstalledDesktop } from "@/components/use-installed-desktop";
import { usePaneFrames } from "@/components/use-pane-frames";
import type { KeybindingActionId } from "@/lib/axisnote/keybindings";
import { useWorkspaceEvent } from "@/lib/workspace/events";
import {
  dropSide,
  evenOut,
  halfOf,
  layOut,
  MAIN_PANE,
  moveDivider,
  noteDrag,
  paneIds,
  readLayout,
  setNoteDrag,
  splitPane,
  subscribeNoteDrag,
  withoutPane,
  writeLayout,
  type Box,
  type Divider,
  type NoteDrag,
  type PaneLayout,
  type Side,
} from "@/lib/workspace/note-panes";
import {
  dropTabs,
  parseTabs,
  placeTab,
  readTabsRaw,
  scrolled,
  setTabsOn,
  subscribeTabs,
  tabAfterClosing,
  updateTabs,
} from "@/lib/workspace/note-tabs";
import type { TabStrip } from "@/lib/workspace/pane-spares";
import { applyToPaths, subscribeTreeChanges, treeListeners, type TreeChange } from "@/lib/workspace/optimistic-tree";
import { frameName, leaveNote, paneFrame, paneOf, setPaneHost } from "@/lib/workspace/pane-window";
import { noteHref, notePathFromHref, workspaceRootHref } from "@/lib/workspace/workspace-ref";

type Props = {
  owner: string;
  repo: string;
  /** Every file in the workspace; null while the list is not known in full. */
  paths: readonly string[] | null;
  /** Where the note's column starts, in px: the open sidebar's width. */
  left: number;
  onNavigate: () => void;
  /** True once the panes are what shows the notes, and the page is not. */
  onSplit: (split: boolean) => void;
  runShortcut: RefObject<(action: KeybindingActionId) => boolean | void>;
  onCompose: () => void;
};

/** How long a closed pane's frame stays, out of sight, for its last save to go out. */
const LINGER_MS = 10_000;

/** A pane's list of tabs; the first one has the window's own. */
const tabsOf = (repo: string, pane: string) => (pane === MAIN_PANE ? repo : `${repo}#${pane}`);

const pathOnly = (href: string) => href.split(/[?#]/)[0];

/** The tabs of each pane, out of the text they were read as. */
function stripsFrom(rawTabs: string, shownKey: string, paths: readonly string[] | null): TabStrip[] {
  const shown = JSON.parse(shownKey) as (string | null)[];
  const known = paths && new Set(paths);
  return (JSON.parse(rawTabs) as string[]).map((raw, i) => ({
    tabs: parseTabs(raw).filter((p) => !known || known.has(p)),
    shown: shown[i] ?? null,
  }));
}

/**
 * The installed desktop app's tabs, and the panes the window splits into when
 * a tab is dropped on the side of one.
 *
 * Until it is split, the note is the page, as it is in a browser. From then on
 * each pane is a frame with this same app in it (lib/workspace/pane-window.ts):
 * a note view answers for a whole window — its address, its keys, its saving —
 * and this way every pane has one to itself. The window keeps the sidebar, the
 * tabs and the dialogs; its address is the active pane's, and an address it
 * goes to (a row of the tree, a search result) is opened in that pane.
 *
 * The frames are made before they are asked for (components/use-pane-frames.ts),
 * so a split shows notes that are drawn already.
 */
export function NotePanes(props: Props) {
  const installed = useInstalledDesktop();
  // Once split it stays so in a window made narrow: the notes are in there.
  const [split, setSplit] = useState(false);
  const { onSplit } = props;
  const tell = useCallback(
    (on: boolean) => {
      setSplit(on);
      onSplit(on);
    },
    [onSplit],
  );
  if (paneOf() !== null || !(installed || split)) return null;
  return (
    <Suspense fallback={null}>
      <Panes key={`${props.owner}/${props.repo}`} {...props} onSplit={tell} />
    </Suspense>
  );
}

function Panes({ owner, repo, paths, left, onNavigate, onSplit, runShortcut, onCompose }: Props) {
  const t = useT();
  const router = useRouter();
  const toast = useToast();
  const base = workspaceRootHref(owner, repo);
  const pathname = usePathname();
  const query = useSearchParams().toString();
  const address = query ? `${pathname}?${query}` : pathname;

  const pathIn = useCallback((href: string) => notePathFromHref(owner, repo, pathOnly(href)), [owner, repo]);
  /** The pane a note is in: shown, or with a tab there. */
  const paneWith = useCallback(
    (l: PaneLayout, href: string): string | null => {
      const ids = paneIds(l.root);
      const shows = (id: string) => pathOnly(l.panes[id].href) === pathOnly(href);
      if (shows(l.active)) return l.active;
      const shown = ids.find(shows);
      if (shown) return shown;
      const path = pathIn(href);
      if (path === null) return null;
      const has = (id: string) => parseTabs(readTabsRaw(owner, tabsOf(repo, id))).includes(path);
      return has(l.active) ? l.active : (ids.find(has) ?? null);
    },
    [owner, repo, pathIn],
  );

  // What was split when the app was last closed. One pane is no split: its
  // tabs are the window's again.
  const [layout, setLayoutState] = useState<PaneLayout | null>(() => {
    const kept = readLayout(owner, repo, base);
    if (!kept) return null;
    const ids = paneIds(kept.root);
    if (ids.length === 1) return null;
    // The address is asked for now; the kept one is from before.
    const at = paneWith(kept, address) ?? kept.active;
    return { ...kept, active: at, panes: { ...kept.panes, [at]: { href: address, frame: at } } };
  });
  const current = useRef(layout);
  const setLayout = useCallback((change: (l: PaneLayout) => PaneLayout) => {
    if (!current.current) return;
    current.current = change(current.current);
    setLayoutState(current.current);
  }, []);
  useEffect(() => {
    const kept = readLayout(owner, repo, base);
    const only = kept && paneIds(kept.root).length === 1 ? paneIds(kept.root)[0] : null;
    if (only !== null && !current.current) {
      if (only !== MAIN_PANE) {
        const list = parseTabs(readTabsRaw(owner, tabsOf(repo, only)));
        updateTabs(owner, repo, () => list);
        dropTabs(owner, tabsOf(repo, only));
      }
      writeLayout(owner, repo, null);
    }
  }, [owner, repo, base]);
  const splitNow = layout !== null;
  useLayoutEffect(() => {
    onSplit(splitNow);
    return () => onSplit(false);
  }, [splitNow, onSplit]);
  useEffect(() => {
    if (layout) writeLayout(owner, repo, layout);
  }, [owner, repo, layout]);

  useEffect(() => {
    setTabsOn(true);
    return () => setTabsOn(false);
  }, []);
  useLayoutEffect(() => {
    if (!splitNow) return;
    const root = document.documentElement;
    root.setAttribute("data-note-tabs", "");
    return () => root.removeAttribute("data-note-tabs");
  }, [splitNow]);

  // ── the room there is ────────────────────────────────────────────────────

  const areaRef = useRef<HTMLDivElement | null>(null);
  const [area, setArea] = useState({ left: 0, w: 0, h: 0 });
  useLayoutEffect(() => {
    const el = areaRef.current;
    if (!el) return;
    const measure = () => {
      const r = el.getBoundingClientRect();
      setArea((a) => (a.left === r.left && a.w === r.width && a.h === r.height ? a : { left: r.left, w: r.width, h: r.height }));
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  const { panes: boxes, dividers } = useMemo(
    () => layOut(layout?.root ?? MAIN_PANE, { x: 0, y: 0, w: area.w, h: area.h }),
    [layout?.root, area],
  );

  // ── the frames ───────────────────────────────────────────────────────────

  const dragging = useSyncExternalStore(subscribeNoteDrag, noteDrag, () => null);
  const open = useMemo(() => (layout ? paneIds(layout.root) : [MAIN_PANE]), [layout]);
  const openKey = open.join("\n");
  const rawTabs = useSyncExternalStore(
    subscribeTabs,
    () => JSON.stringify(openKey.split("\n").map((id) => readTabsRaw(owner, tabsOf(repo, id)))),
    () => "[]",
  );
  const shownKey = JSON.stringify(open.map((id) => pathIn(layout ? layout.panes[id].href : pathname)));
  const strips = useMemo(() => stripsFrom(rawTabs, shownKey, paths), [rawTabs, shownKey, paths]);
  const {
    stock,
    framesRef,
    isSpare,
    ready,
    at: frameAt,
    take,
    wake,
    retire,
  } = usePaneFrames({
    owner,
    repo,
    layout,
    layoutRef: current,
    strips,
    onPage: layout === null,
    dragged: dragging?.path ?? null,
  });
  const titles = useRef(new Map<string, string>());
  /** The frame a pane shows its page in. */
  const frameOf = useCallback(
    (id: string) => framesRef.current.get(current.current?.panes[id]?.frame ?? ""),
    [framesRef],
  );
  const paneWithFrame = useCallback((key: string) => {
    const l = current.current;
    return l ? (Object.keys(l.panes).find((id) => l.panes[id].frame === key) ?? null) : null;
  }, []);

  // ── how they move ────────────────────────────────────────────────────────

  const sections = useRef(new Map<string, HTMLElement>());
  const places = useRef(new Map<string, Box>());
  /** Set by what changes the layout in one step. A dragged border, or the
   * window itself, is followed as it goes. */
  const moving = useRef<{ key?: string; side?: Side; page?: string } | null>(null);
  /** Where a closed pane was, while it fades. */
  const [gone, setGone] = useState<Record<string, Box>>({});
  useLayoutEffect(() => {
    const now = new Map<string, Box>();
    for (const [id, pane] of Object.entries(layout?.panes ?? {})) {
      const box = boxes.get(id);
      if (box) now.set(pane.frame, box);
    }
    const before = places.current;
    places.current = now;
    const how = moving.current;
    moving.current = null;
    if (!how) return;
    for (const [key, box] of now) {
      const el = sections.current.get(key);
      if (!el) continue;
      const was = key === how.page ? { x: 0, y: 0, w: area.w, h: area.h } : before.get(key);
      if (key === how.key && how.side) enter(el, how.side, box);
      else if (was) glide(el, was, box);
      else appear(el);
    }
  }, [boxes, layout?.panes, area]);

  // Addresses this put on the window itself, until the router says them back:
  // those are not somewhere to go.
  const own = useRef<string[]>([]);
  const show = useCallback((href: string) => {
    if (href === window.location.pathname + window.location.search) return;
    own.current.push(href);
    window.history.replaceState(null, "", href);
  }, []);
  const markActive = useCallback(() => {
    const l = current.current;
    for (const [key, frame] of framesRef.current) {
      try {
        frame.contentDocument?.documentElement.toggleAttribute("data-pane-active", key === l?.panes[l.active].frame);
      } catch {}
    }
  }, [framesRef]);
  const activate = useCallback(
    (id: string, focus = false) => {
      const l = current.current;
      if (!l || !l.panes[id]) return;
      if (l.active !== id) {
        setLayout((now) => ({ ...now, active: id }));
        markActive();
        show(l.panes[id].href);
        const title = titles.current.get(l.panes[id].frame);
        if (title) document.title = title;
      }
      if (focus) frameOf(id)?.contentWindow?.focus();
    },
    [setLayout, markActive, show, frameOf],
  );
  const go = useCallback((id: string, href: string, replace = false) => {
    const el = frameOf(id);
    const frame = paneFrame(el);
    if (frame) frame.go(href, replace);
    else el?.contentWindow?.location.replace(href);
  }, [frameOf]);

  // Somewhere the window was sent: a row of the tree, a search result, Back.
  // It goes to the pane that has that note already, or to the active one.
  const seen = useRef(address);
  useEffect(() => {
    if (seen.current === address) return;
    seen.current = address;
    const mine = own.current.indexOf(address);
    if (mine >= 0) {
      own.current.splice(0, mine + 1);
      return;
    }
    const l = current.current;
    if (!l) return;
    const id = paneWith(l, address) ?? l.active;
    activate(id, true);
    go(id, address, true);
    // Kept where it was by a question about unsaved edits: so is the address.
    const timer = setTimeout(() => {
      const now = current.current;
      if (now) show(now.panes[now.active].href);
    }, 2000);
    return () => clearTimeout(timer);
  }, [address, activate, go, paneWith, show]);

  const remove = useCallback(
    (id: string) => {
      const l = current.current;
      const root = l && withoutPane(l.root, id);
      if (!l || !root) return;
      const before = paneIds(l.root);
      const next = before[before.indexOf(id) + 1] ?? before[before.indexOf(id) - 1];
      if (l.active === id) activate(next, true);
      moving.current = {};
      const { frame } = l.panes[id];
      const box = places.current.get(frame);
      setLayout((now) => {
        const panes = { ...now.panes };
        delete panes[id];
        return { ...now, root, panes };
      });
      if (id === MAIN_PANE) updateTabs(owner, repo, () => []);
      else dropTabs(owner, tabsOf(repo, id));
      // Unless its page went on to another pane.
      if (!isSpare(frame)) return;
      if (box) setGone((g) => ({ ...g, [frame]: box }));
      retire(frame, LINGER_MS);
    },
    [owner, repo, activate, setLayout, isSpare, retire],
  );

  // Each call finds what it needs in refs, so the panes are handed one host.
  const compose = useRef(onCompose);
  useEffect(() => {
    compose.current = onCompose;
  });
  useEffect(() => {
    const listening = new WeakSet<Document>();
    setPaneHost({
      report(key, href) {
        frameAt(key, href);
        const doc = framesRef.current.get(key)?.contentDocument;
        if (doc && !listening.has(doc)) {
          listening.add(doc);
          doc.addEventListener(
            "pointerdown",
            () => {
              const id = paneWithFrame(key);
              if (id === null) return;
              activate(id);
              // A menu open in the window closes on a press anywhere.
              document.body.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
            },
            true,
          );
        }
        const id = paneWithFrame(key);
        const l = current.current;
        if (!l || id === null) return;
        if (l.panes[id].href !== href) {
          setLayout((now) => ({ ...now, panes: { ...now.panes, [id]: { ...now.panes[id], href } } }));
        }
        markActive();
        if (l.active === id) show(href);
      },
      ready,
      spare: isSpare,
      title(key, title) {
        titles.current.set(key, title);
        const l = current.current;
        if (l && l.panes[l.active].frame === key) document.title = title;
      },
      run(key, action) {
        const id = paneWithFrame(key);
        if (id === null) return false;
        activate(id);
        return runShortcut.current(action);
      },
      compose(key) {
        const id = paneWithFrame(key);
        if (id === null) return;
        activate(id);
        compose.current();
      },
      scrolled,
      treeListeners,
    });
    return () => setPaneHost(null);
  }, [activate, markActive, runShortcut, setLayout, show, frameAt, framesRef, isSpare, paneWithFrame, ready]);

  // A note shown in a pane nobody is looking at, moved or deleted from the
  // tree. The active pane's is followed by the tree itself.
  useEffect(() => {
    const pending = new Map<number, TreeChange[]>();
    return subscribeTreeChanges({
      begin: (c) => {
        if (c.owner === owner && c.repo === repo) pending.set(c.id, c.changes);
      },
      failed: (id) => void pending.delete(id),
      landed: (id) => {
        const changes = pending.get(id);
        pending.delete(id);
        const l = current.current;
        if (!l || !changes) return;
        for (const pane of paneIds(l.root)) {
          const path = pathIn(l.panes[pane].href);
          if (pane === l.active || path === null) continue;
          const [to] = applyToPaths([path], changes);
          if (to === path) continue;
          if (to !== undefined) {
            go(pane, noteHref(owner, repo, to), true);
            continue;
          }
          const slot = tabsOf(repo, pane);
          const next = tabAfterClosing(parseTabs(readTabsRaw(owner, slot)), path);
          updateTabs(owner, slot, (list) => list.filter((p) => p !== path));
          if (next === null) remove(pane);
          else go(pane, noteHref(owner, repo, next), true);
        }
      },
    });
  }, [owner, repo, go, pathIn, remove]);

  // A save made in a pane is read back there; the tree is the window's.
  const refreshTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useWorkspaceEvent(
    "workspace-write",
    useCallback(() => {
      if (!current.current) return;
      clearTimeout(refreshTimer.current);
      refreshTimer.current = setTimeout(() => router.refresh(), 500);
    }, [router]),
  );

  // The window's look, as Settings changes it.
  useEffect(() => {
    const root = document.documentElement;
    const copy = () => {
      for (const frame of framesRef.current.values()) {
        const to = frame.contentDocument?.documentElement;
        if (!to) continue;
        if (to.className !== root.className) to.className = root.className;
        if (to.style.cssText !== root.style.cssText) to.style.cssText = root.style.cssText;
      }
    };
    const observer = new MutationObserver(copy);
    observer.observe(root, { attributes: true, attributeFilter: ["class", "style"] });
    return () => observer.disconnect();
  }, [framesRef]);

  // ── dropping ─────────────────────────────────────────────────────────────

  /** The mark of a drop that waits for its note, and then gives way to the pane. */
  const [landing, setLanding] = useState<{ mark: Box; done: boolean } | null>(null);
  const busy = useRef(false);
  async function drop(drag: NoteDrag, target: Target) {
    if (busy.current) return;
    busy.current = true;
    try {
      if (target.kind === "side") await splitOff(drag, target);
      else await moveTo(drag, target);
    } finally {
      busy.current = false;
    }
  }

  /** Saved first: a note is read again where it goes. Null when it cannot be. */
  async function leave(frame: HTMLIFrameElement | null | undefined): Promise<{ editing: boolean } | null> {
    const left = await (paneFrame(frame)?.leave() ?? leaveNote());
    if (left.ok) return left;
    toast?.toast("info", t("panes.saveFirst"));
    return null;
  }

  async function splitOff({ path, from }: NoteDrag, target: Extract<Target, { kind: "side" }>) {
    const href = noteHref(owner, repo, path);
    const id = `p${Math.random().toString(36).slice(2, 9)}`;
    const before = current.current;
    const source = from ?? (before ? paneWith(before, href) : null);
    const wasShown = source !== null && pathIn(before ? before.panes[source].href : address) === path;
    const next = source === null ? null : tabAfterClosing(parseTabs(readTabsRaw(owner, tabsOf(repo, source))), path);

    setLanding({ mark: target.mark, done: false });
    // What was typed after the drop would be typed into a page that is leaving.
    if (!before && document.activeElement instanceof HTMLElement) document.activeElement.blur();
    let page: { href: string; frame: string } | null = null;
    let added: { href: string; frame: string };
    let instead: { href: string; frame: string } | null = null;
    const get = async (to: string) => ({ href: to, frame: await take(to) });
    if (!before) {
      const left = await leave(null);
      if (!left) return setLanding(null);
      // The page becomes the first pane, editing if it was.
      const rest = wasShown
        ? next === null ? base : noteHref(owner, repo, next)
        : left.editing ? `${pathname}?edit=1` : pathIn(pathname) === null ? address : pathname;
      [page, added] = await Promise.all([get(rest), get(wasShown && left.editing ? `${href}?edit=1` : href)]);
    } else if (wasShown) {
      // Its frame goes along, with all that is in it.
      added = { ...before.panes[source] };
      if (next !== null) instead = await get(noteHref(owner, repo, next));
    } else added = await get(href);

    // Gone while this waited.
    if (before && (!current.current || !paneIds(current.current.root).includes(target.pane))) {
      return setLanding(null);
    }
    flushSync(() => {
      moving.current = { key: added.frame, side: target.side, page: page && !wasShown ? page.frame : undefined };
      if (page) current.current = { root: MAIN_PANE, active: MAIN_PANE, panes: { [MAIN_PANE]: page } };
      updateTabs(owner, tabsOf(repo, id), () => [path]);
      setLayout((l) => ({
        ...l,
        root: splitPane(l.root, target.pane, target.side, id),
        panes: {
          ...l.panes,
          ...(instead && source !== null ? { [source]: instead } : {}),
          [id]: added,
        },
      }));
      if (source !== null) {
        updateTabs(owner, tabsOf(repo, source), (list) => list.filter((p) => p !== path));
        if (before && wasShown && next === null) {
          const how = moving.current;
          remove(source);
          moving.current = how;
        }
      }
      activate(id);
      setLanding({ mark: target.mark, done: true });
    });
    for (const shown of [page, instead, added]) if (shown) wake(shown.frame);
    markActive();
    frameOf(id)?.contentWindow?.focus();
    setTimeout(() => setLanding((l) => (l?.done ? null : l)), 400);
  }

  async function moveTo({ path, from }: NoteDrag, target: Exclude<Target, { kind: "side" }>) {
    const to = target.pane;
    const slot = tabsOf(repo, to);
    const href = noteHref(owner, repo, path);
    const place = (list: string[]) => placeTab(list, path, target.kind === "strip" ? target.index : list.length);
    if (target.kind === "strip" && from === to) {
      updateTabs(owner, slot, place);
      return;
    }
    const l = current.current;
    if (!l) {
      // Still one page: dropped on it from the tree.
      if (target.kind === "strip") updateTabs(owner, slot, place);
      router.push(href);
      return;
    }
    const source = from ?? paneWith(l, href);
    const wasShown = source !== null && pathIn(l.panes[source].href) === path;
    let moved = href;
    if (wasShown) {
      const left = await leave(frameOf(source));
      if (!left) return;
      if (left.editing) moved = `${href}?edit=1`;
    }
    updateTabs(owner, slot, place);
    if (source !== null && source !== to) {
      const fromSlot = tabsOf(repo, source);
      const next = tabAfterClosing(parseTabs(readTabsRaw(owner, fromSlot)), path);
      updateTabs(owner, fromSlot, (list) => list.filter((p) => p !== path));
      if (wasShown) {
        if (next === null) remove(source);
        else go(source, noteHref(owner, repo, next), true);
      }
    }
    activate(to, true);
    go(to, moved);
  }

  const alone = open.length === 1;
  const stripOf = (id: string) => (
    <NoteTabs
      owner={owner}
      repo={repo}
      activePath={pathIn(layout ? layout.panes[id].href : pathname)}
      paths={paths}
      left={left}
      onNavigate={onNavigate}
      pane={
        layout && {
          id,
          slot: tabsOf(repo, id),
          active: layout.active === id,
          follow: (path) => {
            activate(id, true);
            go(id, path === null ? base : noteHref(owner, repo, path));
          },
          // The last pane stays, with the home in it.
          close: alone ? null : () => remove(id),
        }
      }
    />
  );
  return (
    <div
      ref={areaRef}
      data-note-panes=""
      className={`absolute inset-0 z-40 ${layout ? "overflow-clip bg-background" : "pointer-events-none"}`}
    >
      {!layout && stripOf(MAIN_PANE)}
      {stock.map(({ key, src }) => {
        const id = layout ? (open.find((p) => layout.panes[p].frame === key) ?? null) : null;
        const shown = id === null ? undefined : boxes.get(id);
        // Out of sight a frame has the room a pane would: its text is set.
        const box = shown ?? gone[key] ?? { x: 0, y: 0, w: area.w, h: area.h };
        return (
          <section
            key={key}
            ref={(el) => {
              if (el) sections.current.set(key, el);
              else sections.current.delete(key);
            }}
            aria-label={t("panes.label")}
            className="wsd-pane"
            data-active={(id !== null && layout?.active === id) || undefined}
            data-top={box.y === 0 || undefined}
            data-away={shown ? undefined : gone[key] ? "gone" : "spare"}
            inert={!shown}
            style={
              {
                left: box.x,
                top: box.y,
                width: box.w,
                height: box.h,
                "--pane-left": `${area.left + box.x}px`,
                "--pane-right": `${area.left + box.x + box.w}px`,
              } as CSSProperties
            }
          >
            <div
              className="wsd-pane-strip"
              data-strip={id ?? undefined}
              onPointerDown={() => {
                if (id !== null) activate(id);
              }}
            >
              {id !== null && shown && stripOf(id)}
            </div>
            <iframe
              ref={(el) => {
                if (el) framesRef.current.set(key, el);
              }}
              name={frameName(key)}
              src={src}
              title={t("panes.label")}
            />
          </section>
        );
      })}
      {layout &&
        dividers.map((d) => (
          <Border
            key={`${d.at.join(".")}:${d.index}`}
            divider={d}
            origin={areaRef}
            label={t("panes.resize")}
            onMove={(from, pos) => setLayout((l) => ({ ...l, root: moveDivider(l.root, from, pos) }))}
            onEven={() => {
              moving.current = {};
              setLayout((l) => ({ ...l, root: evenOut(l.root, d) }));
            }}
          />
        ))}
      <DropLayer
        boxes={boxes}
        tabCount={(pane) => parseTabs(readTabsRaw(owner, tabsOf(repo, pane))).length}
        onDrop={(drag, target) => void drop(drag, target)}
      />
      {landing && (
        <div
          className="wsd-drop-area z-[60]"
          data-landing={landing.done ? "done" : "waiting"}
          style={{ left: landing.mark.x, top: landing.mark.y, width: landing.mark.w, height: landing.mark.h }}
        />
      )}
    </div>
  );
}

// ── the border between two panes ─────────────────────────────────────────

function Border({
  divider: d,
  origin,
  label,
  onMove,
  onEven,
}: {
  divider: Divider;
  origin: RefObject<HTMLDivElement | null>;
  label: string;
  onMove: (d: Divider, pos: number) => void;
  onEven: () => void;
}) {
  const row = d.dir === "row";
  const move = (e: ReactPointerEvent<HTMLDivElement>) => {
    // Held by this element, so the frames beside it do not take the moves.
    if (!e.currentTarget.hasPointerCapture(e.pointerId)) return;
    const r = origin.current?.getBoundingClientRect();
    if (r) onMove(d, row ? e.clientX - r.left : e.clientY - r.top);
  };
  return (
    <div
      role="separator"
      aria-orientation={row ? "vertical" : "horizontal"}
      aria-label={label}
      className="wsd-pane-border"
      data-dir={d.dir}
      style={
        row
          ? { left: d.pos, top: d.box.y, height: d.box.h }
          : { top: d.pos, left: d.box.x, width: d.box.w }
      }
      onPointerDown={(e) => {
        if (e.button !== 0) return;
        e.preventDefault();
        e.currentTarget.setPointerCapture(e.pointerId);
      }}
      onPointerMove={move}
      onDoubleClick={onEven}
    />
  );
}

// ── where a dragged note would go ────────────────────────────────────────

type Target =
  | { kind: "side"; pane: string; side: Side; mark: Box }
  | { kind: "into"; pane: string; mark: Box }
  | { kind: "strip"; pane: string; index: number; mark: Box };

const SIDE_LABEL = {
  left: "panes.splitLeft",
  right: "panes.splitRight",
  top: "panes.splitUp",
  bottom: "panes.splitDown",
} as const;

/** Over every pane while a note is dragged: a frame would take the drag for itself. */
function DropLayer({
  boxes,
  tabCount,
  onDrop,
}: {
  boxes: ReadonlyMap<string, Box>;
  tabCount: (pane: string) => number;
  onDrop: (drag: NoteDrag, target: Target) => void;
}) {
  const t = useT();
  const drag = useSyncExternalStore(subscribeNoteDrag, noteDrag, () => null);
  const layerRef = useRef<HTMLDivElement | null>(null);
  const [target, setTarget] = useState<Target | null>(null);

  // The title bar's drag region would keep the strip's drops for the window.
  useEffect(() => {
    if (!drag) return;
    const root = document.documentElement;
    root.setAttribute("data-note-drag", "");
    return () => {
      root.removeAttribute("data-note-drag");
      setTarget(null);
    };
  }, [drag]);

  if (!drag) return null;

  const targetAt = (e: DragEvent): Target | null => {
    const origin = layerRef.current?.getBoundingClientRect();
    if (!origin) return null;
    const x = e.clientX - origin.left;
    const y = e.clientY - origin.top;
    const inside = (b: Box) => x >= b.x && x < b.x + b.w && y >= b.y && y < b.y + b.h;
    const pane = [...boxes].find(([, b]) => inside(b));
    if (!pane) return null;
    const [id, box] = pane;
    const strip = document.querySelector(`[data-strip="${id}"]`);
    const s = strip?.getBoundingClientRect();
    const stripH = s ? s.bottom - origin.top - box.y : 0;
    if (strip && y < box.y + stripH) {
      const tabs = Array.from(strip.querySelectorAll<HTMLElement>(".wsd-note-tab"), (el) => el.getBoundingClientRect());
      let index = tabs.findIndex((r) => e.clientX < r.left + r.width / 2);
      if (index < 0) index = tabs.length;
      const at = tabs[index]?.left ?? tabs.at(-1)?.right ?? Math.max(s!.left, origin.left);
      return { kind: "strip", pane: id, index, mark: { x: at - origin.left - 1, y: box.y + 3, w: 2, h: stripH - 3 } };
    }
    const body = { ...box, y: box.y + stripH, h: box.h - stripH };
    const side = dropSide(body, box, x, y);
    if (side === "into") return drag.from === id ? null : { kind: "into", pane: id, mark: body };
    // Its only tab: there would be nothing left to split from.
    if (drag.from === id && tabCount(id) < 2) return null;
    return { kind: "side", pane: id, side, mark: halfOf(box, side) };
  };

  return (
    <div
      ref={layerRef}
      className="pointer-events-auto absolute inset-0 z-[60]"
      onDragOver={(e) => {
        const next = targetAt(e);
        if (next) {
          e.preventDefault();
          e.dataTransfer.dropEffect = "move";
        }
        setTarget((was) => (JSON.stringify(was) === JSON.stringify(next) ? was : next));
      }}
      onDragLeave={() => setTarget(null)}
      onDrop={(e) => {
        const to = targetAt(e);
        if (!to) return;
        e.preventDefault();
        setNoteDrag(null);
        onDrop(drag, to);
      }}
    >
      {target && (
        <div
          key={target.kind === "strip" ? "line" : "area"}
          className={target.kind === "strip" ? "wsd-drop-line" : "wsd-drop-area"}
          style={{ left: target.mark.x, top: target.mark.y, width: target.mark.w, height: target.mark.h }}
        >
          {target.kind === "side" && <span key={target.side}>{t(SIDE_LABEL[target.side])}</span>}
          {target.kind === "into" && <span key="into">{t("panes.into")}</span>}
        </div>
      )}
    </div>
  );
}
