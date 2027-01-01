"use client";

import Link from "next/link";
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from "react";

import { findNodeByPath } from "@/components/file-tree/shared";
import { useT } from "@/components/i18n";
import { useIsPhone } from "@/components/use-is-phone";
import { useRovingFocus } from "@/components/use-roving-focus";
import { ChevronLeftIcon, ChevronRightIcon } from "@/components/workspace-icons";
import { crumbsOf, foldCrumbs, type Crumb } from "@/lib/workspace/breadcrumbs";
import { emit } from "@/lib/workspace/events";
import { baseName } from "@/lib/workspace/path";
import { buildFileTree } from "@/lib/workspace/tree";
import { filterNodes } from "@/lib/workspace/tree-utils";
import { noteHref } from "@/lib/workspace/workspace-ref";

const PHONE_CRUMBS = 2;
const MENU_WIDTH = 270;

type Props = { owner: string; repo: string; path: string; allPaths: readonly string[] };

/** What the open menu lists: one folder's contents, or the folders left out. */
type View = { folder: string } | { hidden: true };
type Open = { view: View; from: string; left: number };

/**
 * The folders the note is in, above its title. Pressing one lists what is in
 * it. Nothing for a note at the top of the workspace.
 *
 * It sits in the page's top clearance rather than in the flow, so a title is
 * in the same place whether or not its note is in a folder.
 */
export function NoteBreadcrumbs(props: Props) {
  // Keyed: an open menu and the measured width belong to one note.
  return props.path.includes("/") ? <Breadcrumbs key={props.path} {...props} /> : null;
}

function Breadcrumbs({ owner, repo, path, allPaths }: Props) {
  const t = useT();
  const phone = useIsPhone();
  const crumbs = useMemo(() => crumbsOf(path), [path]);
  const navRef = useRef<HTMLElement | null>(null);
  const rowRef = useRef<HTMLDivElement | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const [fits, setFits] = useState(crumbs.length);
  const [open, setOpen] = useState<Open | null>(null);
  const keep = phone ? Math.min(fits, PHONE_CRUMBS) : fits;
  const { head, hidden, tail } = foldCrumbs(crumbs, keep, phone);

  // One fewer until the row is no wider than the column, before it is painted;
  // from the start again when the column changes.
  useLayoutEffect(() => {
    const row = rowRef.current;
    if (row && keep > 1 && row.scrollWidth > row.clientWidth) setFits(keep - 1);
  }, [keep]);
  useEffect(() => {
    const nav = navRef.current;
    if (!nav) return;
    let width = nav.clientWidth;
    const observer = new ResizeObserver(() => {
      if (nav.clientWidth === width) return;
      width = nav.clientWidth;
      setFits(crumbs.length);
    });
    observer.observe(nav);
    return () => observer.disconnect();
  }, [crumbs]);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      if (!(e.target instanceof Node) || !navRef.current?.contains(e.target)) setOpen(null);
    };
    document.addEventListener("pointerdown", onDown);
    return () => document.removeEventListener("pointerdown", onDown);
  }, [open]);

  const toggle = (button: HTMLButtonElement, from: string, view: View) => {
    triggerRef.current = button;
    const room = (navRef.current?.clientWidth ?? 0) - MENU_WIDTH;
    setOpen((now) =>
      now?.from === from ? null : { view, from, left: Math.max(0, Math.min(button.offsetLeft, room)) },
    );
  };
  const button = (from: string, view: View, label: string, text: ReactNode) => (
    <button
      type="button"
      aria-label={label}
      aria-haspopup="true"
      aria-expanded={open?.from === from}
      onClick={(e) => toggle(e.currentTarget, from, view)}
      className={`h-7 min-w-0 truncate rounded-md px-1.5 transition-colors touch:h-11 hover:bg-fill hover:text-ink ${
        open?.from === from ? "bg-fill text-ink" : ""
      }`}
    >
      {text}
    </button>
  );
  const crumb = (c: Crumb) => button(c.path, { folder: c.path }, c.name, c.name);

  const items: { key: string; node: ReactNode }[] = [
    ...head.map((c) => ({ key: c.path, node: crumb(c) })),
    ...(hidden.length > 0
      ? [{ key: "…", node: button("…", { hidden: true }, t("crumbs.hidden"), "…") }]
      : []),
    ...tail.map((c) => ({ key: c.path, node: crumb(c) })),
  ];

  return (
    <nav
      ref={navRef}
      aria-label={t("crumbs.label")}
      className={`relative -mt-8 h-8 cursor-default touch:-mt-11 touch:h-11 print:hidden ${open ? "z-30" : ""}`}
    >
      <div
        ref={rowRef}
        // Out by a button's own padding, so the first name starts on the
        // title's left edge.
        className="-ml-1.5 flex h-full items-center overflow-hidden text-[13px] text-ink-muted"
      >
        {items.map(({ key, node }, i) => (
          <span key={key} className={`flex items-center ${keep > 1 ? "shrink-0" : "min-w-0"}`}>
            {i > 0 && (
              <span aria-hidden className="px-0.5 text-ink-faint">
                ›
              </span>
            )}
            {node}
          </span>
        ))}
      </div>
      {open && (
        <Menu
          // Keyed: each list takes the focus as it appears.
          key={"folder" in open.view ? open.view.folder : "…"}
          owner={owner}
          repo={repo}
          path={path}
          allPaths={allPaths}
          hidden={hidden}
          open={open}
          setView={(view) => setOpen({ ...open, view })}
          close={() => setOpen(null)}
          triggerRef={triggerRef}
        />
      )}
    </nav>
  );
}

const ITEM =
  "flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-[13px] text-ink transition-colors touch:min-h-11 hover:bg-fill focus-visible:bg-fill focus-visible:outline-none data-[active]:bg-fill";

function Menu({
  owner,
  repo,
  path,
  allPaths,
  hidden,
  open,
  setView,
  close,
  triggerRef,
}: Props & {
  hidden: Crumb[];
  open: Open;
  setView: (view: View) => void;
  close: () => void;
  triggerRef: RefObject<HTMLButtonElement | null>;
}) {
  const t = useT();
  const boxRef = useRef<HTMLDivElement | null>(null);
  useRovingFocus({ open: true, containerRef: boxRef, onClose: close, triggerRef });

  const folder = "folder" in open.view ? open.view.folder : null;
  // The file tree's own order, and what it leaves out by default is left out.
  const entries = useMemo(() => {
    if (folder === null) return hidden.map((c) => ({ ...c, dir: true }));
    const tree = buildFileTree(
      allPaths.map((p) => ({ path: p, mode: "100644", type: "blob" as const, sha: "" })),
    );
    const node = findNodeByPath(tree, folder);
    if (!node || node.type !== "dir") return [];
    return filterNodes(node.children, false, false).map((n) => ({
      name: n.type === "dir" ? n.name : baseName(n.path),
      path: n.path,
      dir: n.type === "dir",
    }));
  }, [allPaths, folder, hidden]);
  const opened = open.from === "…" ? null : open.from;

  return (
    <div
      ref={boxRef}
      style={{ left: open.left, width: MENU_WIDTH }}
      className="wsd-glass wsd-glass-thick wsd-glass-lift absolute top-full z-20 mt-1 max-w-full rounded-xl border p-1.5"
    >
      {folder !== null && folder !== opened && (
        <button
          type="button"
          className={`${ITEM} text-ink-muted`}
          aria-label={t("crumbs.back")}
          onClick={() => {
            const up = folder.slice(0, Math.max(0, folder.lastIndexOf("/")));
            // Out of a folder that was left out of the row: back to those.
            setView(opened === null && hidden.some((c) => c.path === folder) ? { hidden: true } : { folder: up });
          }}
        >
          <ChevronLeftIcon className="h-3.5 w-3.5 shrink-0" />
          <span className="truncate">{folder.split("/").pop()}</span>
        </button>
      )}
      <div className="max-h-[min(20rem,50vh)] overflow-y-auto overscroll-contain">
        {entries.map((e) => {
          const active = e.path === path || (e.dir && path.startsWith(`${e.path}/`));
          return e.dir ? (
            <button
              key={e.path}
              type="button"
              className={ITEM}
              data-active={active || undefined}
              onClick={() => setView({ folder: e.path })}
            >
              <span className="min-w-0 flex-1 truncate">{e.name}</span>
              <ChevronRightIcon className="h-3.5 w-3.5 shrink-0 text-ink-faint" />
            </button>
          ) : (
            <Link
              key={e.path}
              href={noteHref(owner, repo, e.path)}
              prefetch={false}
              className={ITEM}
              data-active={active || undefined}
              aria-current={active ? "page" : undefined}
              onClick={close}
            >
              <span className="truncate">{e.name}</span>
            </Link>
          );
        })}
      </div>
      {folder !== null && (
        <div className="mt-1.5 border-t border-line-subtle pt-1.5">
          <button
            type="button"
            className={`${ITEM} text-ink-muted`}
            onClick={() => {
              close();
              emit("reveal-folder", folder);
            }}
          >
            {t("crumbs.reveal")}
          </button>
        </div>
      )}
    </div>
  );
}
