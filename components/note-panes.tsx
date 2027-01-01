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

import { useT } from "@/components/i18n";
import { NoteTabs } from "@/components/note-tabs";
import { useToast } from "@/components/toast";
import { useInstalledDesktop } from "@/components/use-installed-desktop";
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
  tabAfterClosing,
  updateTabs,
} from "@/lib/workspace/note-tabs";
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
    return { ...kept, active: at, panes: { ...kept.panes, [at]: { src: address, href: address } } };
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

  const frames = useRef(new Map<string, HTMLIFrameElement>());
  const titles = useRef(new Map<string, string>());

  // Addresses this put on the window itself, until the router says them back:
  // those are not somewhere to go.
  const own = useRef<string[]>([]);
  const show = useCallback((href: string) => {
    if (href === window.location.pathname + window.location.search) return;
    own.current.push(href);
    window.history.replaceState(null, "", href);
  }, []);
  const markActive = useCallback(() => {
    for (const [id, frame] of frames.current) {
      try {
        frame.contentDocument?.documentElement.toggleAttribute("data-pane-active", id === current.current?.active);
      } catch {}
    }
  }, []);
  const activate = useCallback(
    (id: string, focus = false) => {
      const l = current.current;
      if (!l || !l.panes[id]) return;
      if (l.active !== id) {
        setLayout((now) => ({ ...now, active: id }));
        markActive();
        show(l.panes[id].href);
        const title = titles.current.get(id);
        if (title) document.title = title;
      }
      if (focus) frames.current.get(id)?.contentWindow?.focus();
    },
    [setLayout, markActive, show],
  );
  const go = useCallback((id: string, href: string, replace = false) => {
    const el = frames.current.get(id);
    const frame = paneFrame(el);
    if (frame) frame.go(href, replace);
    else el?.contentWindow?.location.replace(href);
  }, []);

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
      setLayout((now) => ({ ...now, root }));
      if (id === MAIN_PANE) updateTabs(owner, repo, () => []);
      else dropTabs(owner, tabsOf(repo, id));
      setTimeout(() => {
        frames.current.delete(id);
        titles.current.delete(id);
        setLayout((now) => {
          if (paneIds(now.root).includes(id)) return now;
          const panes = { ...now.panes };
          delete panes[id];
          return { ...now, panes };
        });
      }, LINGER_MS);
    },
    [owner, repo, activate, setLayout],
  );

  // Each call finds what it needs in refs, so the panes are handed one host.
  const compose = useRef(onCompose);
  useEffect(() => {
    compose.current = onCompose;
  });
  useEffect(() => {
    const listening = new WeakSet<Document>();
    setPaneHost({
      report(id, href) {
        const l = current.current;
        if (!l?.panes[id]) return;
        const doc = frames.current.get(id)?.contentDocument;
        if (doc && !listening.has(doc)) {
          listening.add(doc);
          doc.addEventListener(
            "pointerdown",
            () => {
              activate(id);
              // A menu open in the window closes on a press anywhere.
              document.body.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
            },
            true,
          );
        }
        if (l.panes[id].href !== href) {
          setLayout((now) => ({ ...now, panes: { ...now.panes, [id]: { ...now.panes[id], href } } }));
        }
        markActive();
        if (l.active === id) show(href);
      },
      title(id, title) {
        titles.current.set(id, title);
        if (current.current?.active === id) document.title = title;
      },
      run(id, action) {
        activate(id);
        return runShortcut.current(action);
      },
      compose(id) {
        activate(id);
        compose.current();
      },
      scrolled,
      treeListeners,
    });
    return () => setPaneHost(null);
  }, [activate, markActive, runShortcut, setLayout, show]);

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
    if (!splitNow) return;
    const root = document.documentElement;
    const copy = () => {
      for (const frame of frames.current.values()) {
        const to = frame.contentDocument?.documentElement;
        if (!to) continue;
        if (to.className !== root.className) to.className = root.className;
        if (to.style.cssText !== root.style.cssText) to.style.cssText = root.style.cssText;
      }
    };
    const observer = new MutationObserver(copy);
    observer.observe(root, { attributes: true, attributeFilter: ["class", "style"] });
    return () => observer.disconnect();
  }, [splitNow]);

  // ── dropping ─────────────────────────────────────────────────────────────

  async function drop(drag: NoteDrag, target: Target) {
    const { path, from } = drag;
    const to = target.pane;
    const slot = tabsOf(repo, to);
    if (target.kind === "strip" && from === to) {
      updateTabs(owner, slot, (list) => placeTab(list, path, target.index));
      return;
    }
    if (!current.current && target.kind !== "side") {
      // Still one page: dropped on it from the tree.
      if (target.kind === "strip") updateTabs(owner, slot, (list) => placeTab(list, path, target.index));
      router.push(noteHref(owner, repo, path));
      return;
    }
    // What is on screen is saved first: it is read again where it goes.
    const source = from ?? (current.current ? paneWith(current.current, noteHref(owner, repo, path)) : null);
    const shownIn = (id: string) => {
      const l = current.current;
      return pathIn(l ? l.panes[id].href : address) === path;
    };
    const wasShown = source !== null && shownIn(source);
    let editing = false;
    if (!current.current || wasShown) {
      const frame = current.current && source !== null ? paneFrame(frames.current.get(source)) : null;
      const left = await (frame ? frame.leave() : leaveNote());
      if (!left.ok) {
        toast?.toast("info", t("panes.saveFirst"));
        return;
      }
      editing = left.editing;
    }
    const href = noteHref(owner, repo, path);
    if (!current.current) {
      // The page becomes the first pane, editing if it was.
      const src = editing ? `${pathname}?edit=1` : address;
      current.current = { root: MAIN_PANE, active: MAIN_PANE, panes: { [MAIN_PANE]: { src, href: src } } };
    }
    const moved = wasShown && editing ? `${href}?edit=1` : href;
    let id = to;
    if (target.kind === "side") {
      id = `p${Math.random().toString(36).slice(2, 9)}`;
      updateTabs(owner, tabsOf(repo, id), () => [path]);
      setLayout((l) => ({
        ...l,
        root: splitPane(l.root, to, target.side, id),
        panes: { ...l.panes, [id]: { src: moved, href: moved } },
      }));
    } else {
      updateTabs(owner, slot, (list) => placeTab(list, path, target.kind === "strip" ? target.index : list.length));
    }
    if (source !== null && source !== id) {
      const fromSlot = tabsOf(repo, source);
      const next = tabAfterClosing(parseTabs(readTabsRaw(owner, fromSlot)), path);
      updateTabs(owner, fromSlot, (list) => list.filter((p) => p !== path));
      if (wasShown) {
        if (next === null) remove(source);
        else if (frames.current.has(source)) go(source, noteHref(owner, repo, next), true);
        else {
          // Its frame is not made yet: it starts there.
          const src = noteHref(owner, repo, next);
          setLayout((l) => ({ ...l, panes: { ...l.panes, [source]: { src, href: src } } }));
        }
      }
    }
    activate(id, true);
    if (target.kind !== "side") go(id, moved);
  }

  const ids = layout ? Object.keys(layout.panes) : [MAIN_PANE];
  const alone = layout ? paneIds(layout.root).length === 1 : true;
  return (
    <div
      ref={areaRef}
      data-note-panes=""
      className={`absolute inset-0 z-40 ${layout ? "bg-background" : "pointer-events-none"}`}
    >
      {ids.map((id) => {
        const box = boxes.get(id);
        const active = !layout || layout.active === id;
        const strip = (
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
                active,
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
        if (!layout) return <div key={id}>{strip}</div>;
        return (
          <section
            key={id}
            aria-label={t("panes.label")}
            className="wsd-pane"
            data-active={active || undefined}
            data-top={box?.y === 0 || undefined}
            hidden={!box}
            style={
              box && ({
                left: box.x,
                top: box.y,
                width: box.w,
                height: box.h,
                "--pane-left": `${area.left + box.x}px`,
                "--pane-right": `${area.left + box.x + box.w}px`,
              } as CSSProperties)
            }
          >
            <div className="wsd-pane-strip" data-strip={id} onPointerDown={() => activate(id)}>
              {strip}
            </div>
            <iframe
              ref={(el) => {
                if (el) frames.current.set(id, el);
              }}
              name={frameName(id)}
              src={layout.panes[id].src}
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
            onEven={() => setLayout((l) => ({ ...l, root: evenOut(l.root, d) }))}
          />
        ))}
      <DropLayer
        boxes={boxes}
        tabCount={(pane) => parseTabs(readTabsRaw(owner, tabsOf(repo, pane))).length}
        onDrop={(drag, target) => void drop(drag, target)}
      />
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
          className={target.kind === "strip" ? "wsd-drop-line" : "wsd-drop-area"}
          style={{ left: target.mark.x, top: target.mark.y, width: target.mark.w, height: target.mark.h }}
        >
          {target.kind === "side" && <span>{t(SIDE_LABEL[target.side])}</span>}
          {target.kind === "into" && <span>{t("panes.into")}</span>}
        </div>
      )}
    </div>
  );
}
