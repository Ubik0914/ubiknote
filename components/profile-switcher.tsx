"use client";

import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";

import { useT } from "@/components/i18n";
import { useToast } from "@/components/toast";
import { useLocalBackendInfo } from "@/components/use-local-backend";
import { usePullToDismiss } from "@/components/use-pull-to-dismiss";
import { XIcon } from "@/components/note-view-icons";
import {
  FolderWorkspaceIcon,
  GitHubIcon,
  LocalWorkspaceIcon,
  SearchIcon,
} from "@/components/workspace-icons";
import type { RepoRow } from "@/components/repositories-tree";
import { backendFor } from "@/lib/workspace/backend";
import { recentFirst } from "@/lib/workspace/local-store-choice";
import { chooseBrowserStorage, openRememberedFolder } from "@/lib/workspace/local-store";
import { workspaceRootHref } from "@/lib/workspace/workspace-ref";

/**
 * The workspace switcher (⌘⇧M) — every workspace this browser can open, in one
 * list, so moving between them is one gesture: browser storage, each folder
 * on this device that it has opened before, and each GitHub repository.
 *
 * The two sides were reachable from different places and neither named the
 * other: the account menu had a single "switch to the other kind" item, and the
 * repository list lived inside the sidebar's own tree, which only exists on the
 * GitHub side. This is the list both of them were describing.
 *
 * Mounted only while it is open (the shell renders it conditionally), so the
 * query and the highlight start fresh every time without an effect to reset
 * them.
 */

type Profile = {
  /** Stable key, and part of what the filter matches against. */
  id: string;
  label: string;
  detail: string;
  href: string;
  icon: React.ReactNode;
  current: boolean;
  /** Reachable right now; a repository the GitHub App is not installed on is not. */
  warning?: string;
  badge?: string;
  /**
   * A folder on this device that the browser has opened before. Picking it
   * opens that folder (asking for its permission again if it has lapsed)
   * before going to the local workspace.
   */
  folderId?: string;
};

type RepoState =
  | { status: "ready"; repos: RepoRow[] }
  | { status: "loading" }
  | { status: "signed-out" }
  | { status: "failed" };

/** How long the exit plays before the switcher unmounts (`wsd-sheet-out`, 280ms). */
const CLOSE_MS = 290;

export function ProfileSwitcher({
  onClose,
  owner,
  repo,
  repos,
}: {
  onClose: () => void;
  owner: string;
  repo: string;
  /**
   * The repositories the shell already has. The GitHub workspace's layout
   * fetches them for the sidebar, so on that side the list is there before the
   * switcher opens; the local workspace has no session to fetch them with, so
   * there it is empty and this component asks the API itself.
   */
  repos: RepoRow[];
}) {
  const router = useRouter();
  const t = useT();
  const toastCtx = useToast();
  const backend = useLocalBackendInfo();
  const listRef = useRef<HTMLUListElement>(null);
  // Drag the sheet down to put it away, the gesture the search palette uses
  // on the same shape of screen. The list is the scroll body: the drag only
  // starts once it is already at the top, so scrolling back up through a long
  // list of repositories never turns into a close.
  // Closing plays the exit first — down past the bottom edge on a phone, the
  // card popping out on a desktop (`wsd-sheet-out`) — and unmounts after it.
  const [closing, setClosing] = useState(false);
  const close = () => {
    if (closing) return;
    setClosing(true);
    window.setTimeout(onClose, CLOSE_MS);
  };

  const pullToDismiss = usePullToDismiss(close, listRef);
  const [query, setQuery] = useState("");
  const [fetched, setFetched] = useState<RepoState>({ status: "loading" });

  // The list names the browser-only workspace as its own row, "local".
  const onLocal = backendFor(owner, repo).id === "local";
  // Which local row is the one open: a folder's when the local workspace is
  // in one, browser storage's otherwise.
  const localId =
    backend.kind === "fs" && backend.folderId ? `folder:${backend.folderId}` : "local";
  // Opens on the workspace you are in: not because you would pick it, but
  // because it is the anchor you are navigating from.
  const [selected, setSelected] = useState(() =>
    onLocal ? localId : `${owner}/${repo}`,
  );

  // Only fetch where the shell has nothing — the local workspace, which has no
  // session to have fetched with. Everywhere else the prop is the answer, so
  // this effect never runs its body.
  const needsFetch = repos.length === 0;
  useEffect(() => {
    if (!needsFetch) return;
    let cancelled = false;
    void (async () => {
      try {
        const res = await fetch("/api/github/repos");
        if (cancelled) return;
        if (res.status === 401) {
          setFetched({ status: "signed-out" });
          return;
        }
        if (!res.ok) {
          setFetched({ status: "failed" });
          return;
        }
        const data = (await res.json()) as {
          repos?: {
            name: string;
            full_name: string;
            private: boolean;
            connected?: boolean;
            owner: { login: string };
          }[];
        };
        if (cancelled) return;
        setFetched({
          status: "ready",
          repos: (data.repos ?? []).map((r) => ({
            owner: r.owner.login,
            repo: r.name,
            fullName: r.full_name,
            private: r.private,
            connected: r.connected,
          })),
        });
      } catch {
        if (!cancelled) setFetched({ status: "failed" });
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [needsFetch]);

  // The prop wins when it has anything, so nothing has to be mirrored into
  // state and there is no effect keeping two copies in step. Memoised because
  // the `{ status: "ready", repos }` branch would otherwise be a new object on
  // every render, and the profile list downstream depends on it.
  const githubs = useMemo<RepoState>(
    () => (needsFetch ? fetched : { status: "ready", repos }),
    [needsFetch, fetched, repos],
  );

  const profiles = useMemo<Profile[]>(() => {
    // Local first: it is the one workspace that is always there, needs no
    // session, and is where someone signed out can still work.
    // Browser storage, then every folder this browser has opened, most
    // recent first: each is a workspace of its own, so each is a row.
    const out: Profile[] = [
      {
        id: "local",
        label: t("profiles.local"),
        detail: t("profiles.local.browser"),
        href: "/local",
        icon: <LocalWorkspaceIcon />,
        current: onLocal && localId === "local",
      },
    ];
    for (const folder of recentFirst(backend.folders)) {
      const id = `folder:${folder.id}`;
      out.push({
        id,
        label: folder.name,
        detail: t("profiles.local.folder"),
        href: "/local",
        icon: <FolderWorkspaceIcon />,
        current: onLocal && localId === id,
        folderId: folder.id,
      });
    }
    if (githubs.status === "ready") {
      for (const r of githubs.repos) {
        out.push({
          id: r.fullName,
          label: r.repo,
          detail: r.owner,
          href: workspaceRootHref(r.owner, r.repo),
          icon: <GitHubIcon />,
          current: !onLocal && r.owner === owner && r.repo === repo,
          badge: r.private ? t("profiles.private") : undefined,
          // `connected === undefined` means the installation list could not be
          // read, which is not the same as "not installed" — say nothing then.
          warning: r.connected === false ? t("profiles.notConnected") : undefined,
        });
      }
    } else if (githubs.status === "signed-out") {
      out.push({
        id: "github-sign-in",
        label: t("profiles.github"),
        detail: t("profiles.github.signIn"),
        href: "/login",
        icon: <GitHubIcon />,
        current: false,
      });
    }
    return out;
  }, [githubs, backend.folders, localId, onLocal, owner, repo, t]);

  // A short, known list, so a plain case-insensitive substring match on the
  // name and its owner. Fuzzy matching earns its keep over hundreds of note
  // paths in the command palette; here it would only make "io" match "Inbox"
  // in a list you can already see all of.
  const results = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return profiles;
    return profiles.filter(
      (p) =>
        p.label.toLowerCase().includes(q) ||
        p.detail.toLowerCase().includes(q) ||
        p.id.toLowerCase().includes(q),
    );
  }, [profiles, query]);

  // The highlight is a row *id*, not an index, so filtering and the repository
  // list arriving mid-flight cannot silently move it — and nothing has to run
  // in an effect to clamp it.
  const activeIndex = Math.max(
    0,
    results.findIndex((p) => p.id === selected),
  );

  useEffect(() => {
    listRef.current
      ?.querySelector<HTMLElement>(`[data-idx="${activeIndex}"]`)
      ?.scrollIntoView({ block: "nearest" });
  }, [activeIndex]);

  const move = (delta: number) => {
    const next = results[Math.min(Math.max(activeIndex + delta, 0), results.length - 1)];
    if (next) setSelected(next.id);
  };

  const pick = (p: Profile | undefined) => {
    if (!p) return;
    close();
    if (p.current) return;
    if (p.folderId) {
      // Called straight from the key press or click: a folder whose permission
      // has lapsed can only ask for it again inside that gesture.
      void openRememberedFolder(p.folderId)
        .catch(() => false)
        .then((ok) => {
          if (ok) router.push(p.href);
          else toastCtx?.toast("error", t("profiles.local.folderFailed", { name: p.label }));
        });
      return;
    }
    // Browser storage, picked while the local workspace is in a folder: the
    // switch the storage picker would make. Left alone when nothing has been
    // chosen yet, so the local workspace still asks.
    if (p.id === "local" && backend.kind === "fs") chooseBrowserStorage();
    router.push(p.href);
  };

  return (
    <div
      // The whole screen on a phone, a card below `md`'s 10vh. Picking a
      // workspace is a destination, not a glance: the list is as long as the
      // repositories you have, every row is a touch target, and a card
      // floating in the middle of a phone gives it a fraction of the screen to
      // do that in while showing a strip of the workspace you are leaving
      // behind it. Nothing back there is readable through the scrim anyway.
      className={`wsd-glass-scrim ${closing ? "wsd-fade-out pointer-events-none" : "wsd-fade-in"} fixed inset-0 z-50 flex md:items-start md:justify-center md:px-4 md:pt-[10vh]`}
      onClick={close}
      role="dialog"
      aria-modal="true"
      aria-label={t("profiles.title")}
    >
      {/* The wrapper carries the drag, never the glass: a transform on the
          same element cancels backdrop-filter in Chromium, and on an ancestor
          it makes that ancestor the backdrop root. At rest there is no
          transform at all — `undefined`, not `translateY(0)`, which is enough
          to flatten it. */}
      <div
        className="flex w-full md:h-auto md:max-w-md"
        style={{
          transform:
            pullToDismiss.pull > 0 ? `translateY(${pullToDismiss.pull}px)` : undefined,
          transition: pullToDismiss.releasing
            ? "transform 220ms cubic-bezier(0.16, 1, 0.3, 1)"
            : undefined,
        }}
        onTouchStart={pullToDismiss.onPullStart}
        onTouchMove={pullToDismiss.onPullMove}
        onTouchEnd={pullToDismiss.onPullEnd}
      >
      {/* No width cap, no rounding and no border on a phone — the stretch
          comes from the row above being a plain `flex`, whose items fill the
          cross axis until `md:items-start` lets them be their own height. */}
      <div
        // `wsd-sheet-in` rather than `wsd-pop-in`: the same class the settings
        // dialog uses for the same split — a screen that rises from the bottom
        // below `md`, the card popping in place above it. A pop scales the
        // whole phone screen, which reads as the page lurching.
        className={`wsd-glass wsd-glass-thick wsd-glass-lift ${closing ? "wsd-sheet-out" : "wsd-sheet-in"} flex w-full flex-col overflow-hidden md:rounded-xl md:border`}
        onClick={(e) => e.stopPropagation()}
      >
        {/* The grabber, and the visible way out of a sheet that fills the
            screen. Phone only — on a desktop the card has a backdrop to click
            and an Escape key, and nothing to drag. It carries the status bar's
            clearance, being the top of the screen now. */}
        <div className="flex shrink-0 justify-center pb-1 pt-[calc(var(--wsd-top-inset)+0.5rem)] md:hidden">
          <span
            aria-hidden="true"
            className={`h-1 w-9 rounded-full transition-colors ${
              pullToDismiss.armed
                ? "bg-blue-500/80"
                : "bg-zinc-400/50 dark:bg-zinc-500/50"
            }`}
          />
        </div>
        <div className="flex items-center gap-2 border-b border-line-subtle px-3 py-2">
          <SearchIcon />
          <input
            autoFocus
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Escape") {
                e.preventDefault();
                close();
              } else if (e.key === "ArrowDown") {
                e.preventDefault();
                move(1);
              } else if (e.key === "ArrowUp") {
                e.preventDefault();
                move(-1);
              } else if (e.key === "Enter") {
                // Same reason as the command palette: Enter while an IME is
                // composing is confirming the text, not choosing a row.
                if (e.nativeEvent.isComposing || e.keyCode === 229) return;
                e.preventDefault();
                pick(results[activeIndex]);
              }
            }}
            placeholder={t("profiles.placeholder")}
            className="flex-1 bg-transparent text-base text-ink outline-none placeholder:text-ink-quiet md:text-sm"
          />
          <kbd className="hidden rounded-md border border-line-strong px-1.5 py-0.5 text-[10px] text-ink-dim sm:inline">
            esc
          </kbd>
          <button
            type="button"
            onClick={onClose}
            aria-label={t("profiles.close")}
            className="-mr-1 flex h-9 w-9 shrink-0 items-center justify-center rounded-md text-ink-muted hover:bg-fill md:hidden"
          >
            <XIcon />
          </button>
        </div>

        <ul
          ref={listRef}
          aria-busy={githubs.status === "loading" || undefined}
          // Takes the rest of the screen on a phone, and the home indicator's
          // room at the foot so the last row can be scrolled clear of it.
          className="min-h-0 flex-1 overflow-y-auto py-1 pb-[var(--wsd-safe-bottom)] text-base md:max-h-[50vh] md:flex-none md:pb-1 md:text-sm"
        >
          {results.map((p, i) => (
            <li key={p.id} data-idx={i}>
              <button
                type="button"
                onMouseMove={() => setSelected(p.id)}
                onClick={() => pick(p)}
                aria-current={p.current ? "true" : undefined}
                className={`flex w-full items-center gap-2.5 px-3 py-2.5 text-left md:py-2 ${
                  i === activeIndex
                    ? "bg-blue-100/60 dark:bg-blue-900/40"
                    : "hover:bg-fill/60"
                }`}
              >
                <span className="shrink-0 text-ink-muted">{p.icon}</span>
                <span className="min-w-0 flex-1">
                  <span className="flex items-center gap-1.5">
                    <span className="truncate text-ink">
                      {p.label}
                    </span>
                    {p.badge && (
                      <span className="shrink-0 rounded border border-line-strong px-1 text-[10px] text-ink-muted">
                        {p.badge}
                      </span>
                    )}
                  </span>
                  <span
                    className={`block truncate text-xs ${
                      p.warning
                        ? "text-amber-600 dark:text-amber-400"
                        : "text-ink-muted"
                    }`}
                  >
                    {p.warning ?? p.detail}
                  </span>
                </span>
                {p.current && (
                  <span className="shrink-0 rounded-full bg-blue-500/15 px-2 py-0.5 text-[10px] font-medium text-blue-600 dark:text-blue-300">
                    {t("profiles.current")}
                  </span>
                )}
              </button>
            </li>
          ))}

          {/* Said *in* the list rather than instead of it: the local workspace
              is always a row above, so a GitHub problem must not replace it. */}
          {githubs.status === "loading" && <RepoRowsSkeleton />}
          {githubs.status === "failed" && (
            <li className="px-4 py-3 text-center text-xs text-ink-quiet">
              {t("profiles.github.failed")}
            </li>
          )}
          {githubs.status === "ready" && githubs.repos.length === 0 && (
            <li className="px-4 py-3 text-center text-xs text-ink-quiet">
              {t("profiles.github.none")}
            </li>
          )}
          {results.length === 0 && (
            <li className="px-4 py-6 text-center text-xs text-ink-quiet">
              {t("profiles.empty")}
            </li>
          )}
        </ul>
      </div>
      </div>
    </div>
  );
}

/**
 * The repositories, while they are still being fetched: rows in the shape of
 * the rows that are coming, rather than a line of text saying so.
 *
 * It lives here, next to the list it imitates, because that is what keeps the
 * two in step — the padding, the gap and the icon's size below are the real
 * row's, copied, and a change to one that is not made to the other shows up
 * as the list jumping when it loads.
 *
 * Only the GitHub side is ever unknown. The local workspace is a real row
 * above this one from the first frame, which is why these are appended to the
 * list rather than standing in for it.
 *
 * Hidden from assistive technology, which is told by the list's own
 * `aria-busy` instead: these bars say "something is coming" by their shape,
 * and shape is the one thing a screen reader cannot read.
 */
function RepoRowsSkeleton() {
  // Four, and of different lengths: enough to read as "a list is coming", few
  // enough not to promise a particular number of repositories.
  const rows = [
    { name: "w-1/2", owner: "w-1/4" },
    { name: "w-2/5", owner: "w-1/5" },
    { name: "w-3/5", owner: "w-1/3" },
    { name: "w-1/3", owner: "w-1/5" },
  ];
  return (
    <li aria-hidden="true" className="block wsd-skeleton">
      {rows.map((row, i) => (
        <div key={i} className="flex items-center gap-2.5 px-3 py-2.5 md:py-2">
          <div className="h-4 w-4 shrink-0 rounded bg-fill-strong" />
          {/* The gap is what makes the placeholder the same height as the row
              it stands in for — the two bars are shorter than the two lines of
              text, so the difference goes between them. It changes at `md`
              because the name's own line does (`text-base` to `text-sm`). */}
          <div className="min-w-0 flex-1 space-y-3.5 md:space-y-2.5">
            <div className={`h-3.5 rounded bg-fill-strong ${row.name}`} />
            <div className={`h-3 rounded bg-fill-strong/70 ${row.owner}`} />
          </div>
        </div>
      ))}
    </li>
  );
}
