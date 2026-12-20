"use client";

import { usePlugins, type PluginPaletteCommand } from "@/components/plugins";
import { usePathname, useRouter } from "next/navigation";
import { useDeferredValue, useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { createPortal } from "react-dom";

import { useWorkspaceNotes } from "@/components/use-workspace-notes";
import { MIN_BODY_QUERY, searchBodies, type BodyHit } from "@/lib/workspace/palette-search";

import { fuzzyMatch, type FuzzyCandidate, type FuzzyResult } from "@/lib/workspace/fuzzy";
import { makeCandidateComparator } from "@/lib/workspace/search-sort";
import type { TreeNode } from "@/lib/workspace/tree";
import { noteHref } from "@/lib/workspace/workspace-ref";
import { readRecentNotes, pushRecentNote } from "@/lib/workspace/recent-notes";
import type { SearchSort } from "@/lib/workspace/settings-types";
import { XIcon } from "@/components/note-view-icons";
import { useSheetDrag } from "@/components/use-sheet-drag";
import { useVisualViewport } from "@/components/use-visual-viewport";
import { tapHaptic } from "@/lib/haptics";
import { useT } from "@/components/i18n";
import { apiReadFile, apiRecentFiles, BatchApiError } from "@/lib/workspace/file-api";
import { emit } from "@/lib/workspace/events";
import { searchInNote, type InNoteHit } from "@/lib/workspace/in-note-search";
import { getLiveDoc } from "@/lib/workspace/live-doc";
import { ChevronRightIcon } from "@/components/workspace-icons";


type Props = {
  open: boolean;
  onClose: () => void;
  nodes: TreeNode[];
  owner: string;
  repo: string;
  /** The branch notes are read from, for searching inside one. */
  gitRef: string;
  showDotDirs?: boolean;
  showClaudeMd?: boolean;
  defaultSort?: SearchSort;
};

export function flattenMarkdown(
  nodes: TreeNode[],
  showDotDirs: boolean,
  showClaudeMd = false,
): FuzzyCandidate[] {
  const out: FuzzyCandidate[] = [];
  const walk = (ns: TreeNode[]) => {
    for (const n of ns) {
      if (!showDotDirs && n.name.startsWith(".")) continue;
      if (n.type === "file" && n.isMarkdown) {
        if (!showClaudeMd && /^claude\.md$/i.test(n.name)) continue;
        out.push({ label: n.name.replace(/\.md$/i, ""), path: n.path });
      } else if (n.type === "dir") {
        walk(n.children);
      }
    }
  };
  walk(nodes);
  return out;
}

export function buildHref(owner: string, repo: string, path: string): string {
  return noteHref(owner, repo, path);
}

function Highlight({
  text,
  indices,
}: {
  text: string;
  indices: number[];
}) {
  if (indices.length === 0) return <>{text}</>;
  const set = new Set(indices);
  const out: React.ReactNode[] = [];
  for (let i = 0; i < text.length; i++) {
    if (set.has(i)) {
      out.push(
        <span key={i} className="font-semibold text-blue-600 dark:text-blue-400">
          {text[i]}
        </span>,
      );
    } else {
      out.push(text[i]);
    }
  }
  return <>{out}</>;
}

export function CommandPalette({
  open,
  onClose,
  nodes,
  owner,
  repo,
  gitRef,
  showDotDirs = false,
  showClaudeMd = false,
  defaultSort = "name",
}: Props) {
  const router = useRouter();
  const pathname = usePathname();
  const t = useT();
  const [query, setQuery] = useState("");
  // Searching inside one note, as a browser's address bar searches inside a
  // site: → on a note opens it, and the field becomes that note's search.
  const [scope, setScope] = useState<{ path: string; label: string } | null>(null);
  // The note's text: null while it is read, "" if it could not be.
  const [scopeText, setScopeText] = useState<string | null>(null);
  const [scopeFailed, setScopeFailed] = useState(false);
  const [active, setActive] = useState(0);
  const [recentCommitMap, setRecentCommitMap] = useState<Record<string, string> | null>(null);
  const [recentCommitLoading, setRecentCommitLoading] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLUListElement>(null);
  const sheetRef = useRef<HTMLDivElement>(null);
  const scrimRef = useRef<HTMLDivElement>(null);
  const grabberRef = useRef<HTMLDivElement>(null);
  const highlightRef = useRef<HTMLLIElement>(null);
  // Drag the sheet down to put it away: by its grabber (mouse or finger), or
  // by pulling down on the list once it is scrolled to the top.
  const sheetDrag = useSheetDrag(
    { sheet: sheetRef, scrim: scrimRef, grabber: grabberRef, list: listRef },
    onClose,
  );
  const onCloseRef = useRef(onClose);
  useEffect(() => {
    onCloseRef.current = onClose;
  });
  // Set right before onClose() in pick() — picking a result navigates via
  // router.push first, so the history-consuming back() below must not run
  // then: it would pop that fresh navigation instead of the search-open
  // marker sitting underneath it, bouncing the user back to the page they
  // searched from instead of the note they picked.
  const navigatingAwayRef = useRef(false);

  const candidates = useMemo(
    () => flattenMarkdown(nodes, showDotDirs, showClaudeMd),
    [nodes, showDotDirs, showClaudeMd],
  );

  // Re-read each time the palette opens so the recent-list reflects opens that
  // happened since the previous mount.
  const recentNotes = useMemo(
    () => (open && defaultSort === "recent" ? readRecentNotes() : []),
    [open, defaultSort],
  );

  // Invalidate the recent-commit cache when the user switches repos so we
  // don't sort the new repo's files by the old repo's timestamps.
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- reset the per-repo cache when the repo changes
    setRecentCommitMap(null);
  }, [owner, repo]);

  // Lazy-fetch per-file last-commit timestamps once when the user picks the
  // recent-commit sort. Cached for the lifetime of the component.
  useEffect(() => {
    if (!open || defaultSort !== "recent-commit") return;
    // Every backend dates its files: a repository by its last commits, the
    // local workspace by each file's last write (backend-local.ts).
    if (recentCommitMap !== null || recentCommitLoading) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- enter loading state before the lazy fetch
    setRecentCommitLoading(true);
    const ctrl = new AbortController();
    apiRecentFiles(owner, repo, ctrl.signal)
      .then((files) => {
        setRecentCommitMap(files);
      })
      .catch((e) => {
        // Signed out: the browser is already on its way to sign in again.
        if (e instanceof BatchApiError && e.status === 401) return;
        // Network/other failure: fall back to empty map so we don't keep retrying.
        setRecentCommitMap({});
      })
      .finally(() => setRecentCommitLoading(false));
    return () => ctrl.abort();
  }, [open, defaultSort, owner, repo, recentCommitMap, recentCommitLoading]);

  // Orders candidates by the chosen Search sort. Shared by the default
  // (empty-query) list and the search results, so the setting applies whether
  // or not you've typed. Recency sorts leave files with no known recency tied
  // (see makeCandidateComparator) so they don't degrade to an alphabetical
  // order that pins `_index`-style names to the top.
  const compareBySort = useMemo(
    () =>
      makeCandidateComparator(defaultSort, {
        recentPaths: recentNotes,
        commitDates: recentCommitMap ?? undefined,
      }),
    [defaultSort, recentNotes, recentCommitMap],
  );

  const sortedDefault = useMemo(
    () => candidates.slice().sort(compareBySort),
    [candidates, compareBySort],
  );

  // The chosen sort is waiting on data it has not got yet. Same rule as the
  // notes board: a list ordered by a condition is not ready until the
  // condition is answered, and showing it meanwhile means the reader picks
  // from an order that is about to change under them.
  const awaitingSortData =
    defaultSort === "recent-commit" && recentCommitMap === null;

  const results = useMemo(() => {
    if (!query.trim()) {
      return sortedDefault
        .slice(0, 50)
        .map((c) => ({ ...c, score: 0, indices: [] as number[] }));
    }
    // Fuzzy-match to filter (and to highlight the matched chars), but order the
    // matches by the chosen Search sort so the setting is honored while
    // searching. The match score is only a tiebreaker between equal sort keys.
    const q = query.trim();
    const matched: FuzzyResult[] = [];
    for (const item of candidates) {
      const m = fuzzyMatch(q, item.label) ?? fuzzyMatch(q, item.path);
      if (m) matched.push({ ...item, ...m });
    }
    matched.sort((a, b) => {
      const c = compareBySort(a, b);
      return c !== 0 ? c : b.score - a.score;
    });
    return matched.slice(0, 50);
  }, [query, candidates, sortedDefault, compareBySort]);

  // Notes found by their text (or, for `#tag`, by their tags), below the
  // names (lib/workspace/palette-search.ts). Read only while the palette is
  // open. The open note counts with what is on screen, unsaved edits and all.
  const workspaceNotes = useWorkspaceNotes(owner, repo, gitRef, undefined, {
    active: open,
    refreshOnFocus: false,
  });
  // Deferred: scanning thousands of notes must never hold up the keystroke.
  const bodyQuery = useDeferredValue(query);
  const body = useMemo(() => {
    const q = bodyQuery.trim();
    if (scope || !workspaceNotes.notes || q.startsWith(">")) return null;
    if (!q.startsWith("#") && q.length < MIN_BODY_QUERY) return null;
    const live = getLiveDoc();
    const notes = live
      ? workspaceNotes.notes.map((n) => (n.path === live.path ? { path: n.path, content: live.text } : n))
      : workspaceNotes.notes;
    // A tag query lists every tagged note, named or not; a text query leaves
    // out the notes already offered by name.
    const exclude = q.startsWith("#") ? new Set<string>() : new Set(results.map((r) => r.path));
    return searchBodies(notes, q, exclude);
  }, [bodyQuery, scope, workspaceNotes.notes, results]);
  const bodyHits = useMemo<BodyHit[]>(() => body?.hits ?? [], [body]);
  // `#tag` replaces the name results; anything else adds to them.
  const tagMode = !scope && query.trim().startsWith("#");
  // `>` lists commands — the ones the workspace's plugins add
  // (components/plugins.tsx) — instead of notes, as an editor's palette does.
  const commandMode = !scope && query.trimStart().startsWith(">");
  const pluginCommands = usePlugins()?.commands;
  const commandRows = useMemo(() => {
    if (!commandMode || !pluginCommands) return [];
    const q = query.trimStart().slice(1).trim();
    if (!q) return pluginCommands.map((c) => ({ ...c, indices: [] as number[] }));
    const out: (PluginPaletteCommand & { indices: number[]; score: number })[] = [];
    for (const c of pluginCommands) {
      const m = fuzzyMatch(q, c.title);
      if (m) out.push({ ...c, indices: m.indices, score: m.score });
      // The plugin's name, or the command's id (`note-stats`), finds it
      // too — the id is the one name that is always in Latin letters.
      else if (fuzzyMatch(q, c.pluginName) || fuzzyMatch(q, c.key)) out.push({ ...c, indices: [], score: 0 });
    }
    return out.sort((a, b) => b.score - a.score);
  }, [commandMode, pluginCommands, query]);
  const nameRows = tagMode || commandMode ? [] : results;
  const bodyWaiting =
    !scope && query.trim().length >= MIN_BODY_QUERY && workspaceNotes.notes === null && workspaceNotes.loading;

  const [prevQuery, setPrevQuery] = useState(query);
  if (prevQuery !== query) {
    setPrevQuery(query);
    setActive(0);
  }

  const [prevOpen, setPrevOpen] = useState(open);
  if (prevOpen !== open) {
    setPrevOpen(open);
    if (open) {
      setQuery("");
      setActive(0);
      setScope(null);
    }
  }

  // The scoped note's text: what is on screen when it is the open note (it
  // may have edits not yet saved), else what the workspace holds.
  useEffect(() => {
    if (!scope) return;
    const live = getLiveDoc();
    if (live && live.path === scope.path) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- the open note's buffer, read once on entering
      setScopeText(live.text);
      return;
    }
    let alive = true;
    setScopeText(null);
    setScopeFailed(false);
    apiReadFile(owner, repo, gitRef, scope.path)
      .then((file) => {
        if (alive) setScopeText(file.content);
      })
      .catch(() => {
        if (!alive) return;
        setScopeText("");
        setScopeFailed(true);
      });
    return () => {
      alive = false;
    };
  }, [scope, owner, repo, gitRef]);

  const hits = useMemo<InNoteHit[]>(
    () => (scope && scopeText !== null ? searchInNote(scopeText, query) : []),
    [scope, scopeText, query],
  );
  const rowCount = scope ? hits.length : commandMode ? commandRows.length : nameRows.length + bodyHits.length;

  // The sheet outlives `open` by its exit: closing plays it sliding away, and
  // only then is it unmounted. Opening starts it below the screen ("enter")
  // and lets go of it on the next frame, so it springs up.
  const [shown, setShown] = useState(open);
  const [phase, setPhase] = useState<"enter" | "open" | "closing">("enter");
  if (open && !shown) {
    setShown(true);
    setPhase("enter");
  } else if (open && phase === "closing") {
    setPhase("open");
  } else if (!open && shown && phase !== "closing") {
    setPhase("closing");
  }
  useEffect(() => {
    if (!shown) return;
    if (phase === "enter") {
      let second = 0;
      const first = requestAnimationFrame(() => {
        second = requestAnimationFrame(() => setPhase("open"));
      });
      return () => {
        cancelAnimationFrame(first);
        cancelAnimationFrame(second);
      };
    }
    if (phase === "closing") {
      const timer = window.setTimeout(() => setShown(false), 300);
      return () => window.clearTimeout(timer);
    }
  }, [phase, shown]);

  // Above the on-screen keyboard, and never taller than what it leaves.
  useVisualViewport(sheetRef, shown);

  useEffect(() => {
    if (open) requestAnimationFrame(() => inputRef.current?.focus());
  }, [open]);

  // Makes the Android back gesture close search instead of leaving the app or
  // the page underneath: push a history entry while open, and treat a
  // popstate as a close. If it closes some other way first (Escape, the X
  // button) the pushed entry would otherwise sit there needing an extra back
  // press later — consume it with history.back() in that case instead. Not
  // when picking a result: see navigatingAwayRef above.
  useEffect(() => {
    if (!open) return;
    history.pushState({ wsdSearch: true }, "");
    let closedViaPopState = false;

    function onPopState() {
      closedViaPopState = true;
      onCloseRef.current();
    }
    window.addEventListener("popstate", onPopState);
    return () => {
      window.removeEventListener("popstate", onPopState);
      if (!closedViaPopState && !navigatingAwayRef.current) history.back();
      navigatingAwayRef.current = false;
    };
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const el = listRef.current?.querySelector<HTMLElement>(
      `[data-idx="${active}"]`,
    );
    el?.scrollIntoView({ block: "nearest" });
  }, [active, open]);

  // The highlight is one shape that slides from row to row, rather than a
  // background that blinks off one and on the next.
  useEffect(() => {
    const row = listRef.current?.querySelector<HTMLElement>(`[data-idx="${active}"]`);
    if (!row) {
      setStyles(highlightRef.current, { opacity: "0" });
      return;
    }
    setStyles(highlightRef.current, {
      opacity: "1",
      transform: `translateY(${row.offsetTop}px)`,
      height: `${row.offsetHeight}px`,
    });
  }, [active, results, bodyHits, hits, scope, shown, phase]);

  if (!shown) return null;

  const pick = (idx: number) => {
    if (scope) {
      pickHit(idx);
      return;
    }
    if (commandMode) {
      const command = commandRows[idx];
      if (!command) return;
      tapHaptic();
      onClose();
      command.run();
      return;
    }
    if (idx >= nameRows.length) {
      const hit = bodyHits[idx - nameRows.length];
      if (hit) openAtLine(hit.path, hit.line);
      return;
    }
    const item = nameRows[idx];
    if (!item) return;
    tapHaptic();
    pushRecentNote(item.path);
    navigatingAwayRef.current = true;
    router.push(buildHref(owner, repo, item.path));
    onClose();
  };

  /** Open a note at a line: in place when it is the one already open. */
  const openAtLine = (path: string, line: number) => {
    tapHaptic();
    pushRecentNote(path);
    const href = buildHref(owner, repo, path);
    if (pathname === href) {
      emit("reveal-line", { path, line });
      onClose();
      return;
    }
    navigatingAwayRef.current = true;
    router.push(`${href}?line=${line}`);
    onClose();
  };

  /** Into a note's own search: the field clears and becomes that note's. */
  const enterScope = (idx: number) => {
    const fromBody = idx >= nameRows.length;
    const item = fromBody ? bodyHits[idx - nameRows.length] : nameRows[idx];
    if (!item) return;
    tapHaptic();
    setScope({ path: item.path, label: item.label });
    // From a text match, keep looking for the same words inside the note.
    setQuery(fromBody && body?.kind === "text" ? query.trim() : "");
    setActive(0);
    inputRef.current?.focus();
  };

  /** Back to searching notes by name. */
  const leaveScope = () => {
    if (!scope) return;
    const label = scope.label;
    setScope(null);
    setScopeText(null);
    setQuery(label);
    setActive(0);
    inputRef.current?.focus();
  };

  /** Open the scoped note at a line: in place when it is already open. */
  const pickHit = (idx: number) => {
    const hit = hits[idx];
    if (!scope || !hit) return;
    openAtLine(scope.path, hit.line);
  };

  // Drawn on <body>, not where the shell mounts it. Inside the shell it shared
  // a stacking context with the note, and CodeMirror's ⌘F panel painted over
  // it at the same z-index, which is why ⌘F had been switched off (#874).
  // The theme lives on <html>, so nothing it wears is lost by moving.
  return createPortal(
    <>
      <div
        ref={scrimRef}
        data-phase={phase}
        className="wsd-glass-scrim wsd-search-scrim fixed inset-0 z-50"
        onClick={onClose}
        aria-hidden="true"
      />
      {/* The sheet. The transform that moves it is on this wrapper and the
          glass is on the panel inside, because a transform on the same element
          cancels backdrop-filter in Chromium — and at rest the wrapper has no
          transform at all (`none`, see .wsd-search-sheet), so the glass is
          glass whenever it is still. */}
      <div
        ref={sheetRef}
        data-phase={phase}
        role="dialog"
        aria-modal="true"
        aria-label="Search notes"
        className="wsd-search-sheet fixed inset-x-0 z-50 mx-auto w-full md:max-w-2xl md:px-4"
      >
        <div
          className="wsd-glass wsd-glass-thick wsd-glass-lift wsd-search-panel flex flex-col overflow-hidden rounded-t-[28px] border border-b-0"
          onClick={(e) => e.stopPropagation()}
        >
          {/* The grabber: drag it down (finger or mouse) to put the sheet away. */}
          <div
            className="flex shrink-0 cursor-grab touch-none justify-center pb-1.5 pt-2.5 active:cursor-grabbing"
            {...sheetDrag.grabber}
          >
            <div ref={grabberRef} aria-hidden="true" className="wsd-search-grabber h-1.5 w-10 rounded-full" />
          </div>
          <div className="wsd-search-in mx-3 mb-2 flex items-center gap-2 rounded-2xl bg-zinc-900/[0.05] px-3 py-2 dark:bg-white/[0.07]" style={{ "--d": "60ms" } as CSSProperties}>
            <SearchIcon active={query.trim() !== ""} busy={awaitingSortData || (scope !== null && scopeText === null)} />
            {/* The note being searched inside, at the head of the field — the
                way an address bar shows the site it is searching. */}
            {scope && (
              <button
                type="button"
                onClick={leaveScope}
                title={t("palette.scope.leave")}
                className="wsd-pop-in flex max-w-[45%] shrink-0 items-center gap-1 rounded-lg bg-blue-600 px-2 py-0.5 text-xs font-medium text-white dark:bg-blue-500"
              >
                <span className="truncate">{scope.label}</span>
                <span aria-hidden="true" className="opacity-70">
                  ×
                </span>
              </button>
            )}
            <input
              ref={inputRef}
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => {
                const input = e.currentTarget;
                const caretAtStart = input.selectionStart === 0 && input.selectionEnd === 0;
                const caretAtEnd = input.selectionStart === input.value.length;
                if (e.key === "Escape") {
                  e.preventDefault();
                  // Out of a note's search first; a second Escape closes.
                  if (scope) leaveScope();
                  else onClose();
                } else if (e.key === "ArrowRight" && !scope && !commandMode && caretAtEnd && active < rowCount) {
                  e.preventDefault();
                  enterScope(active);
                } else if (
                  scope &&
                  ((e.key === "ArrowLeft" && caretAtStart) || (e.key === "Backspace" && input.value === ""))
                ) {
                  e.preventDefault();
                  leaveScope();
                } else if (e.key === "ArrowDown") {
                  e.preventDefault();
                  setActive((a) => Math.min(a + 1, rowCount - 1));
                } else if (e.key === "ArrowUp") {
                  e.preventDefault();
                  setActive((a) => Math.max(a - 1, 0));
                } else if (e.key === "Enter") {
                  // IME変換確定のEnterでは遷移させない。日本語入力で変換中に
                  // Enterを押すと一発でノートを開いてしまうため、変換中
                  // (isComposing / keyCode 229) は一度見送って確定だけさせる。
                  if (e.nativeEvent.isComposing || e.keyCode === 229) {
                    return;
                  }
                  e.preventDefault();
                  pick(active);
                }
              }}
              placeholder={scope ? t("palette.scope.placeholder") : t("palette.placeholder")}
              aria-label={scope ? t("palette.scope.label", { name: scope.label }) : undefined}
              className="min-w-0 flex-1 bg-transparent text-base text-ink outline-none placeholder:text-ink-quiet md:text-sm"
            />
            {query && (
              <button
                type="button"
                onClick={() => {
                  setQuery("");
                  inputRef.current?.focus();
                }}
                aria-label="Clear search"
                className="wsd-search-clear -mr-1 flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-ink-muted transition-colors hover:bg-inverse/10"
              >
                <XIcon />
              </button>
            )}
            <kbd className="hidden rounded-md border border-line-strong px-1.5 py-0.5 text-[10px] text-ink-dim md:inline">
              esc
            </kbd>
          </div>
          <ul
            ref={listRef}
            className="wsd-search-in relative min-h-0 flex-1 overflow-y-auto overscroll-contain px-2 pb-2 text-base md:text-sm"
            style={{ "--d": "110ms" } as CSSProperties}
            {...sheetDrag.list}
          >
            <li ref={highlightRef} aria-hidden="true" role="presentation" className="wsd-search-highlight" />
            {scope ? (
              scopeText === null ? (
                <li aria-busy="true" className="wsd-search-empty px-4 py-10 text-center text-sm text-ink-quiet md:text-xs">
                  {t("palette.scope.loading")}
                </li>
              ) : hits.length === 0 ? (
                <li className="wsd-search-empty flex flex-col items-center gap-3 px-4 py-10 text-center text-sm text-ink-quiet md:text-xs">
                  <EmptyIcon />
                  {scopeFailed
                    ? t("palette.scope.failed")
                    : query.trim()
                      ? t("palette.scope.none")
                      : t("palette.scope.noHeadings")}
                </li>
              ) : (
                hits.map((hit, i) => (
                  <li
                    key={`${hit.line}-${i}`}
                    data-idx={i}
                    className="wsd-search-row relative"
                    style={{ "--i": Math.min(i, 14) } as CSSProperties}
                  >
                    <button
                      type="button"
                      onMouseMove={() => setActive(i)}
                      onClick={() => pickHit(i)}
                      className="flex w-full items-baseline gap-3 rounded-xl px-3 py-2.5 text-left transition-[scale] duration-150 ease-out active:scale-[0.98] md:py-2"
                    >
                      <span className="w-8 shrink-0 text-right font-mono text-xs tabular-nums text-ink-quiet">
                        {hit.line}
                      </span>
                      <span
                        className={`min-w-0 flex-1 truncate text-zinc-800 dark:text-zinc-100 ${hit.level ? "font-medium" : ""}`}
                        style={hit.level ? { paddingLeft: `${(hit.level - 1) * 0.75}rem` } : undefined}
                      >
                        {hit.match ? (
                          <>
                            {hit.text.slice(0, hit.match[0])}
                            <span className="font-semibold text-blue-600 dark:text-blue-400">
                              {hit.text.slice(hit.match[0], hit.match[1])}
                            </span>
                            {hit.text.slice(hit.match[1])}
                          </>
                        ) : (
                          hit.text
                        )}
                      </span>
                    </button>
                  </li>
                ))
              )
            ) : commandMode ? (
              commandRows.length === 0 ? (
                <li className="wsd-search-empty flex flex-col items-center gap-3 px-4 py-10 text-center text-sm text-zinc-400 md:text-xs">
                  <EmptyIcon />
                  {t("palette.commands.none")}
                </li>
              ) : (
                <>
                  <SectionHeader>{t("palette.section.commands")}</SectionHeader>
                  {commandRows.map((c, i) => (
                    <li
                      key={c.key}
                      data-idx={i}
                      className="wsd-search-row relative"
                      style={{ "--i": Math.min(i, 14) } as CSSProperties}
                    >
                      <button
                        type="button"
                        onMouseMove={() => setActive(i)}
                        onClick={() => pick(i)}
                        className="flex w-full items-baseline justify-between gap-3 rounded-xl px-3 py-2.5 text-left transition-[scale] duration-150 ease-out active:scale-[0.98] md:py-2"
                      >
                        <span className="min-w-0 truncate text-zinc-900 dark:text-zinc-100">
                          <Highlight text={c.title} indices={c.indices} />
                        </span>
                        <span className="shrink-0 text-sm text-zinc-400 md:text-xs">{c.pluginName}</span>
                      </button>
                    </li>
                  ))}
                </>
              )
            ) : awaitingSortData ? (
              <li aria-busy="true" className="wsd-search-empty px-4 py-10 text-center text-sm text-ink-quiet md:text-xs">
                Sorting by last updated…
              </li>
            ) : rowCount === 0 ? (
              <li
                aria-busy={bodyWaiting || undefined}
                className="wsd-search-empty flex flex-col items-center gap-3 px-4 py-10 text-center text-sm text-ink-quiet md:text-xs"
              >
                <EmptyIcon />
                {bodyWaiting ? t("palette.body.loading") : tagMode ? t("palette.tags.none") : "No matching notes found"}
              </li>
            ) : (
              <>
                {nameRows.length > 0 && bodyHits.length > 0 && (
                  <SectionHeader>{t("palette.section.names")}</SectionHeader>
                )}
                {nameRows.map((r, i) => (
                  <li
                    key={r.path}
                    data-idx={i}
                    className="wsd-search-row relative"
                    style={{ "--i": Math.min(i, 14) } as CSSProperties}
                  >
                    <button
                      type="button"
                      onMouseMove={() => setActive(i)}
                      onClick={() => pick(i)}
                      className="flex w-full flex-col items-start gap-0.5 rounded-xl py-2.5 pl-3 pr-12 text-left transition-[scale] duration-150 ease-out active:scale-[0.98] md:py-2"
                    >
                      <span className="max-w-full truncate text-ink">
                        <Highlight text={r.label} indices={r.indices} />
                      </span>
                      <span className="max-w-full truncate text-sm text-ink-quiet md:text-xs">
                        {r.path}
                      </span>
                    </button>
                    <ScopeButton
                      label={t("palette.scope.enter", { name: r.label })}
                      hint={t("palette.scope.hint")}
                      shown={i === active}
                      onClick={() => enterScope(i)}
                      onHover={() => setActive(i)}
                    />
                  </li>
                ))}
                {bodyHits.length > 0 && (
                  <SectionHeader>
                    {tagMode ? t("palette.section.tags") : t("palette.section.body")}
                    {body?.truncated ? ` · ${t("palette.body.truncated")}` : ""}
                  </SectionHeader>
                )}
                {bodyHits.map((h, j) => {
                  const i = nameRows.length + j;
                  return (
                    <li
                      key={`body:${h.path}`}
                      data-idx={i}
                      className="wsd-search-row relative"
                      style={{ "--i": Math.min(i, 14) } as CSSProperties}
                    >
                      <button
                        type="button"
                        onMouseMove={() => setActive(i)}
                        onClick={() => pick(i)}
                        className="flex w-full flex-col items-start gap-0.5 rounded-xl py-2.5 pl-3 pr-12 text-left transition-[scale] duration-150 ease-out active:scale-[0.98] md:py-2"
                      >
                        <span className="flex max-w-full items-baseline gap-2">
                          <span className="truncate text-ink">{h.label}</span>
                          {h.more > 0 && (
                            <span className="shrink-0 rounded-full bg-zinc-900/[0.06] px-1.5 text-[10px] tabular-nums text-ink-muted dark:bg-white/10">
                              {t("palette.body.more", { count: h.more })}
                            </span>
                          )}
                        </span>
                        <span className="max-w-full truncate text-sm text-ink-muted md:text-xs">
                          {!tagMode && (
                            <span className="mr-1.5 font-mono tabular-nums text-ink-quiet">{h.line}</span>
                          )}
                          {h.match ? (
                            <>
                              {h.text.slice(0, h.match[0])}
                              <mark className="rounded-sm bg-transparent font-semibold text-blue-600 dark:text-blue-400">
                                {h.text.slice(h.match[0], h.match[1])}
                              </mark>
                              {h.text.slice(h.match[1])}
                            </>
                          ) : (
                            h.text
                          )}
                        </span>
                      </button>
                      <ScopeButton
                        label={t("palette.scope.enter", { name: h.label })}
                        hint={t("palette.scope.hint")}
                        shown={i === active}
                        onClick={() => enterScope(i)}
                        onHover={() => setActive(i)}
                      />
                    </li>
                  );
                })}
                {bodyWaiting && (
                  <li aria-busy="true" className="px-4 py-3 text-center text-xs text-ink-quiet">
                    {t("palette.body.loading")}
                  </li>
                )}
              </>
            )}
          </ul>
          <div className="hidden items-center justify-between gap-3 border-t border-line-subtle/70 px-4 py-2 text-[10px] text-ink-quiet md:flex">
            <span>
              {scope
                ? t("palette.scope.footer")
                : `↑↓ Navigate · ↵ Open · → ${t("palette.scope.hint")}${
                    pluginCommands && pluginCommands.length > 0 ? ` · ${t("palette.commands.hint")}` : ""
                  } · esc Close`}
            </span>
            <span>⌘G to open</span>
          </div>
        </div>
      </div>
    </>,
    document.body,
  );
}

/** A heading between the palette's groups of rows. Not a row: no data-idx. */
function SectionHeader({ children }: { children: ReactNode }) {
  return (
    <li
      role="presentation"
      className="px-3 pb-1 pt-3 text-[11px] font-semibold uppercase tracking-wide text-ink-quiet first:pt-1"
    >
      {children}
    </li>
  );
}

/** Search inside this note — what → does from the keyboard. Shown on the
 *  highlighted row, and always on a touch screen, where there is no →. */
function ScopeButton({
  label,
  hint,
  shown,
  onClick,
  onHover,
}: {
  label: string;
  hint: string;
  shown: boolean;
  onClick: () => void;
  onHover: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      onMouseMove={onHover}
      aria-label={label}
      title={label}
      className={`absolute right-2 top-1/2 flex h-8 -translate-y-1/2 items-center gap-1 rounded-lg px-2 text-xs text-ink-muted transition-opacity hover:bg-zinc-900/[0.06] hover:text-zinc-800 touch:opacity-100 dark:hover:bg-white/10 dark:hover:text-zinc-100 ${
        shown ? "opacity-100" : "opacity-0"
      }`}
    >
      <span className="hidden md:inline">{hint}</span>
      <ChevronRightIcon className="h-3.5 w-3.5" />
    </button>
  );
}

/** Inline styles written outside React's render, by effects. */
function setStyles(el: HTMLElement | null, styles: Record<string, string>): void {
  if (!el) return;
  for (const [name, value] of Object.entries(styles)) {
    if (value === "") el.style.removeProperty(name);
    else el.style.setProperty(name, value);
  }
}

function EmptyIcon() {
  return (
    <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <circle cx="11" cy="11" r="7" />
      <path d="m20 20-3.5-3.5" />
      <path d="M8.5 11h5" />
    </svg>
  );
}

/** Lights up while there is a query, and turns while the list waits on its sort. */
function SearchIcon({ active, busy }: { active: boolean; busy: boolean }) {
  return (
    <svg
      width="16"
      height="16"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      data-active={active || undefined}
      data-busy={busy || undefined}
      className="wsd-search-icon shrink-0"
      aria-hidden="true"
    >
      <circle cx="11" cy="11" r="7" />
      <line x1="21" y1="21" x2="16.65" y2="16.65" />
    </svg>
  );
}
