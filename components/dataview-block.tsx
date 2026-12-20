"use client";

// Dataview, part four: the view.
//
// A ```dataview block in a note, read: the query is parsed and run over every
// note in the workspace, and the result is drawn as a table, a list or a task
// list. The notes come from the same place the Notes screen and the backlinks
// read them (components/use-workspace-notes.ts), so a saved edit anywhere
// reaches every view on its own — the pages are re-read for changed notes
// only (lib/dataview/metadata.ts) and the query runs again in memory.
//
// Nothing the view does writes to a note. Column widths, hidden columns and
// a clicked sort are the reader's view of it, kept on this device.

import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";

import { useT } from "@/components/i18n";
import { useWorkspaceNotes } from "@/components/use-workspace-notes";
import {
  matchesSource,
  runQuery,
  sortCompare,
  valueText,
  type QueryResult,
  type ResultRow,
} from "@/lib/dataview/engine";
import { type LinkValue, type Page, type Value, pagesFor } from "@/lib/dataview/metadata";
import { DataviewError, parseQuery } from "@/lib/dataview/query";
import { noteHref } from "@/lib/workspace/workspace-ref";
import { storageKey } from "@/lib/branding";
import { CheckMarkIcon, CrossMarkIcon, SortIcon } from "@/components/ui-glyphs";

/** Where a note's ```dataview blocks run, set by the note that holds them. */
export type DataviewScope = {
  owner: string;
  repo: string;
  gitRef: string;
  /** The note holding the block, for `this`. */
  path: string;
  /** Off unless beta features are on: the block then shows as code. */
  enabled: boolean;
  /** The note is open read-only: a ```base view shows, but does not write. */
  readOnly?: boolean;
};

const DataviewContext = createContext<DataviewScope | null>(null);

export function DataviewProvider({ scope, children }: { scope: DataviewScope; children: ReactNode }) {
  return <DataviewContext.Provider value={scope}>{children}</DataviewContext.Provider>;
}

/** Where views in this note run, or null outside a workspace note. */
export function useDataviewScope(): DataviewScope | null {
  return useContext(DataviewContext);
}

/** Whether a ```dataview block here renders as a view rather than as code. */
export function useDataviewEnabled(): boolean {
  return useContext(DataviewContext)?.enabled ?? false;
}

/**
 * The ```dataview code element: the view where it may render, the code where
 * it may not (beta off, or outside a workspace — the docs site).
 */
export function DataviewCode({ source, fallback }: { source: string; fallback: ReactNode }) {
  const enabled = useDataviewEnabled();
  return enabled ? <DataviewBlock source={source} /> : <>{fallback}</>;
}

/** The <pre> around it: no code box around a rendered view. */
export function DataviewPre({
  line,
  fallback,
  children,
}: {
  line?: number;
  fallback: ReactNode;
  children: ReactNode;
}) {
  const enabled = useDataviewEnabled();
  return enabled ? <div data-line={line}>{children}</div> : <>{fallback}</>;
}

/** How many rows a block draws before it asks to show more. */
const PAGE_ROWS = 200;

/**
 * The first `limit` rows across sections, each section with its share —
 * worked out before drawing, so a long result draws only what is shown.
 */
function take<S>(sections: S[], rowsOf: (s: S) => ResultRow[], limit: number): { section: S; rows: ResultRow[] }[] {
  const out: { section: S; rows: ResultRow[] }[] = [];
  let left = limit;
  for (const section of sections) {
    if (left <= 0) break;
    const rows = rowsOf(section).slice(0, left);
    left -= rows.length;
    out.push({ section, rows });
  }
  return out;
}

type Sort = { col: number; desc: boolean } | null;
type ViewPrefs = { widths: Record<number, number>; hidden: number[] };

function prefsKey(path: string, source: string): string {
  let h = 0;
  for (let i = 0; i < source.length; i++) h = (Math.imul(31, h) + source.charCodeAt(i)) | 0;
  return storageKey(`dataview:${path}:${(h >>> 0).toString(36)}`);
}

function readPrefs(key: string): ViewPrefs {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return { widths: {}, hidden: [] };
    const v = JSON.parse(raw) as Partial<ViewPrefs>;
    return { widths: v.widths ?? {}, hidden: Array.isArray(v.hidden) ? v.hidden : [] };
  } catch {
    return { widths: {}, hidden: [] };
  }
}

function writePrefs(key: string, prefs: ViewPrefs): void {
  try {
    if (Object.keys(prefs.widths).length === 0 && prefs.hidden.length === 0) localStorage.removeItem(key);
    else localStorage.setItem(key, JSON.stringify(prefs));
  } catch {
    /* private mode or full storage: the view still works, it just forgets */
  }
}

/** The view for one ```dataview block. */
export function DataviewBlock({ source }: { source: string }) {
  const scope = useContext(DataviewContext);
  if (!scope) return null;
  return <DataviewRun source={source} scope={scope} />;
}

function DataviewRun({ source, scope }: { source: string; scope: DataviewScope }) {
  const t = useT();
  const { notes, loading, error: listError, truncated } = useWorkspaceNotes(scope.owner, scope.repo, scope.gitRef);

  const parsed = useMemo(() => {
    try {
      return { query: parseQuery(source), error: null };
    } catch (e) {
      return { query: null, error: e instanceof DataviewError ? e : new DataviewError(String(e)) };
    }
  }, [source]);

  const workspace = `${scope.owner}/${scope.repo}@${scope.gitRef}`;
  const pages = useMemo(() => (notes ? pagesFor(workspace, notes) : null), [workspace, notes]);

  const run = useMemo(() => {
    if (!parsed.query || !pages) return null;
    try {
      return { result: runQuery(parsed.query, pages, { currentPath: scope.path }), error: null };
    } catch (e) {
      return { result: null, error: e instanceof Error ? e.message : String(e) };
    }
  }, [parsed.query, pages, scope.path]);

  // Only notes this query reads: a broken block in a folder it never looks at
  // is not this view's to report.
  const unreadable = useMemo(() => {
    if (!pages || !parsed.query) return 0;
    const from = parsed.query.from;
    return pages.filter((p) => p.frontmatterError && (!from || matchesSource(p, from))).length;
  }, [pages, parsed.query]);

  let body: ReactNode;
  if (parsed.error) {
    body = <QueryError source={source} error={parsed.error} />;
  } else if (run?.error) {
    body = <RunError message={run.error} />;
  } else if (!run) {
    body = listError ? <Notice tone="warn">{t("dv.unavailable")}</Notice> : <Loading />;
  } else {
    body = <ResultView result={run.result!} pages={pages!} scope={scope} source={source} />;
  }

  const type = parsed.query?.type;
  return (
    <section className="wsd-dv not-prose my-4 overflow-hidden rounded-xl border border-line-subtle bg-white/60 dark:bg-zinc-900/40" aria-label="Dataview">
      <header className="flex items-center gap-2 border-b border-zinc-200/80 px-3 py-1.5 text-[11px] text-ink-muted dark:border-zinc-800">
        <span className="font-semibold uppercase tracking-wide">Dataview</span>
        {type && <span className="rounded bg-fill px-1.5 py-px font-mono">{type}</span>}
        <span className="rounded-full border border-amber-300/70 px-1.5 py-px text-[10px] text-amber-700 dark:border-amber-700/60 dark:text-amber-400">
          {t("dv.beta")}
        </span>
        <span className="ml-auto flex items-center gap-2">
          {loading && run && <span className="wsd-dv-pulse" aria-label={t("dv.loading")} />}
          {run?.result && (
            <span className="tabular-nums">
              {run.result.total === 1 ? t("dv.count.one") : t("dv.count", { n: run.result.total })}
            </span>
          )}
        </span>
      </header>
      {body}
      {(truncated || unreadable > 0) && run?.result && (
        <footer className="border-t border-zinc-200/80 px-3 py-1.5 text-[11px] text-ink-muted dark:border-zinc-800">
          {truncated && <p>{t("dv.truncated")}</p>}
          {unreadable > 0 && (
            <p>{unreadable === 1 ? t("dv.frontmatterError.one") : t("dv.frontmatterError", { n: unreadable })}</p>
          )}
        </footer>
      )}
    </section>
  );
}

// ── states ──────────────────────────────────────────────────────────────────

function Loading() {
  const t = useT();
  return (
    <div className="space-y-2 px-3 py-3" role="status" aria-label={t("dv.loading")}>
      {[72, 56, 64].map((w) => (
        <div key={w} className="h-3 animate-pulse rounded bg-zinc-200/80 dark:bg-zinc-800" style={{ width: `${w}%` }} />
      ))}
    </div>
  );
}

function Notice({ tone, children }: { tone: "muted" | "warn"; children: ReactNode }) {
  return (
    <p
      className={`px-3 py-4 text-sm ${
        tone === "warn" ? "text-amber-700 dark:text-amber-400" : "text-ink-muted"
      }`}
    >
      {children}
    </p>
  );
}

function QueryError({ source, error }: { source: string; error: DataviewError }) {
  const t = useT();
  const lines = source.replace(/\n$/, "").split("\n");
  return (
    <div className="px-3 py-3 text-sm" role="alert">
      <p className="font-medium text-red-700 dark:text-red-400">{t("dv.error.title")}</p>
      <p className="mt-1 text-ink-soft">{error.message}</p>
      {error.line !== undefined && (
        <>
          <p className="mt-1 text-xs text-zinc-500">{t("dv.error.at", { line: error.line, column: error.column ?? 1 })}</p>
          <pre className="mt-2 overflow-x-auto rounded-md bg-zinc-100 p-2 font-mono text-xs leading-relaxed dark:bg-zinc-800/80">
            {lines.map((line, i) => (
              <div key={i} className={i + 1 === error.line ? "text-red-700 dark:text-red-300" : "text-zinc-500"}>
                {line || " "}
                {i + 1 === error.line && (
                  <div aria-hidden className="text-red-600 dark:text-red-400">
                    {" ".repeat(Math.max(0, (error.column ?? 1) - 1))}^
                  </div>
                )}
              </div>
            ))}
          </pre>
        </>
      )}
    </div>
  );
}

function RunError({ message }: { message: string }) {
  const t = useT();
  return (
    <div className="px-3 py-3 text-sm" role="alert">
      <p className="font-medium text-red-700 dark:text-red-400">{t("dv.error.run")}</p>
      <p className="mt-1 text-ink-soft">{message}</p>
    </div>
  );
}

// ── values ──────────────────────────────────────────────────────────────────

function isLinkValue(v: Value): v is LinkValue {
  return typeof v === "object" && v !== null && !Array.isArray(v) && (v as LinkValue).kind === "link";
}
function isDateValue(v: Value): boolean {
  return typeof v === "object" && v !== null && !Array.isArray(v) && (v as { kind?: string }).kind === "date";
}

/** A link's target: an exact path, else a note with that name. */
function resolveLink(link: LinkValue, pages: readonly Page[]): string | null {
  const want = link.path.toLowerCase().replace(/\.(md|markdown)$/i, "");
  const exact = pages.find((p) => p.path.toLowerCase().replace(/\.(md|markdown)$/i, "") === want);
  if (exact) return exact.path;
  const name = want.split("/").pop();
  return pages.find((p) => String(p.file.name).toLowerCase() === name)?.path ?? null;
}

function Cell({ value, pages, scope }: { value: Value; pages: readonly Page[]; scope: DataviewScope }) {
  if (value === null || value === undefined || value === "") {
    return <span className="text-ink-hint">—</span>;
  }
  if (Array.isArray(value)) {
    if (value.length === 0) return <span className="text-ink-hint">—</span>;
    return (
      <span className="flex flex-wrap gap-1">
        {value.map((v, i) => (
          <span key={i} className="rounded bg-fill px-1.5 py-px text-[0.85em]">
            <Cell value={v} pages={pages} scope={scope} />
          </span>
        ))}
      </span>
    );
  }
  if (isLinkValue(value)) {
    const target = resolveLink(value, pages);
    if (!target) return <span className="text-zinc-500">{value.display}</span>;
    return (
      <Link href={noteHref(scope.owner, scope.repo, target)} className="text-[var(--wsd-link)] underline-offset-2 hover:underline">
        {value.display}
      </Link>
    );
  }
  if (typeof value === "boolean") {
    return (
      <span aria-label={String(value)} className="inline-flex align-middle">
        {value ? <CheckMarkIcon /> : <CrossMarkIcon className="text-ink-faint" />}
      </span>
    );
  }
  if (typeof value === "number") return <span className="tabular-nums">{valueText(value)}</span>;
  if (isDateValue(value)) return <span className="tabular-nums">{valueText(value)}</span>;
  return <>{valueText(value)}</>;
}

function NoteLink({ page, scope, className = "" }: { page: Page; scope: DataviewScope; className?: string }) {
  return (
    <Link
      href={noteHref(scope.owner, scope.repo, page.path)}
      className={`text-[var(--wsd-link)] underline-offset-2 hover:underline ${className}`}
      title={page.path}
    >
      {String(page.file.name)}
    </Link>
  );
}

function groupTitle(result: QueryResult, key: Value | undefined): string {
  const text = key === undefined || key === null || key === "" ? "—" : valueText(key);
  return result.groupLabel ? `${result.groupLabel}: ${text}` : text;
}

// ── result ──────────────────────────────────────────────────────────────────

function ResultView({
  result,
  pages,
  scope,
  source,
}: {
  result: QueryResult;
  pages: readonly Page[];
  scope: DataviewScope;
  source: string;
}) {
  const t = useT();
  if (result.total === 0) {
    return <Notice tone="muted">{result.type === "TASK" ? t("dv.emptyTasks") : t("dv.empty")}</Notice>;
  }
  if (result.type === "TABLE") return <TableView result={result} pages={pages} scope={scope} source={source} />;
  if (result.type === "LIST") return <ListView result={result} pages={pages} scope={scope} />;
  return <TaskView result={result} scope={scope} />;
}

function ShowMore({ hidden, onMore }: { hidden: number; onMore: () => void }) {
  const t = useT();
  if (hidden <= 0) return null;
  return (
    <button
      type="button"
      onClick={onMore}
      className="w-full border-t border-zinc-200/80 px-3 py-2 text-xs text-ink-muted transition hover:bg-zinc-100/70 hover:text-zinc-800 dark:border-zinc-800 dark:hover:bg-zinc-800/60 dark:hover:text-zinc-200"
    >
      {t("dv.more", { n: Math.min(hidden, PAGE_ROWS) })}
    </button>
  );
}

function ListView({ result, pages, scope }: { result: QueryResult; pages: readonly Page[]; scope: DataviewScope }) {
  const [limit, setLimit] = useState(PAGE_ROWS);
  const parts = take(result.groups, (g) => g.rows, limit);
  return (
    <div className="px-3 py-2 text-sm">
      {parts.map(({ section: group, rows }, gi) => {
        return (
          <div key={gi} className={gi > 0 ? "mt-3" : ""}>
            {result.grouped && (
              <div className="mb-1 text-xs font-semibold text-ink-dim">
                {groupTitle(result, group.key)} <span className="font-normal tabular-nums">({group.rows.length})</span>
              </div>
            )}
            <ul className="list-disc space-y-0.5 pl-5 marker:text-ink-quiet">
              {rows.map((row, i) => (
                <li key={`${row.page.path}:${i}`}>
                  {result.withoutId ? (
                    <Cell value={row.cells[0] ?? null} pages={pages} scope={scope} />
                  ) : (
                    <>
                      <NoteLink page={row.page} scope={scope} />
                      {row.cells.length > 0 && (
                        <span className="text-ink-muted">
                          {": "}
                          <Cell value={row.cells[0]} pages={pages} scope={scope} />
                        </span>
                      )}
                    </>
                  )}
                </li>
              ))}
            </ul>
          </div>
        );
      })}
      <div className="-mx-3 -mb-2 mt-2">
        <ShowMore hidden={result.total - limit} onMore={() => setLimit((n) => n + PAGE_ROWS)} />
      </div>
    </div>
  );
}

function TaskView({ result, scope }: { result: QueryResult; scope: DataviewScope }) {
  const [limit, setLimit] = useState(PAGE_ROWS);
  // Ungrouped, tasks gather under the note they live in, as Dataview shows
  // them; grouped, under the group, each with its note beside it.
  const sections: { title?: string; page?: Page; rows: ResultRow[] }[] = result.grouped
    ? result.groups.map((g) => ({ title: groupTitle(result, g.key), rows: g.rows }))
    : (() => {
        const byPage = new Map<string, { page: Page; rows: ResultRow[] }>();
        for (const row of result.groups[0].rows) {
          const s = byPage.get(row.page.path);
          if (s) s.rows.push(row);
          else byPage.set(row.page.path, { page: row.page, rows: [row] });
        }
        return [...byPage.values()];
      })();
  const parts = take(sections, (s) => s.rows, limit);
  return (
    <div className="px-3 py-2 text-sm">
      {parts.map(({ section, rows }, si) => {
        return (
          <div key={si} className={si > 0 ? "mt-3" : ""}>
            <div className="mb-1 text-xs font-semibold text-ink-muted">
              {section.page ? <NoteLink page={section.page} scope={scope} /> : section.title}{" "}
              <span className="font-normal tabular-nums">({section.rows.length})</span>
            </div>
            <ul className="wsd-dv-tasks space-y-0.5">
              {rows.map((row) => (
                <li key={`${row.page.path}:${row.task!.line}`} className="flex items-start gap-2">
                  <span
                    aria-hidden
                    className={`mt-[0.2em] grid h-3.5 w-3.5 shrink-0 place-items-center rounded-[3px] border text-[9px] leading-none ${
                      row.task!.completed
                        ? "border-[var(--wsd-accent)] bg-[var(--wsd-accent)] text-white"
                        : "border-line-strong"
                    }`}
                  >
                    {row.task!.completed ? <CheckMarkIcon size={10} /> : null}
                  </span>
                  <Link
                    href={noteHref(scope.owner, scope.repo, row.page.path)}
                    className={`wsd-dv-plain min-w-0 flex-1 ${
                      row.task!.completed ? "text-ink-faint line-through" : ""
                    }`}
                  >
                    {row.task!.text}
                  </Link>
                  {!section.page && (
                    <span className="shrink-0 text-xs text-ink-faint">{String(row.page.file.name)}</span>
                  )}
                </li>
              ))}
            </ul>
          </div>
        );
      })}
      <div className="-mx-3 -mb-2 mt-2">
        <ShowMore hidden={result.total - limit} onMore={() => setLimit((n) => n + PAGE_ROWS)} />
      </div>
    </div>
  );
}

// ── the table ───────────────────────────────────────────────────────────────

function TableView({
  result,
  pages,
  scope,
  source,
}: {
  result: QueryResult;
  pages: readonly Page[];
  scope: DataviewScope;
  source: string;
}) {
  const t = useT();
  const router = useRouter();
  const key = prefsKey(scope.path, source);
  const [prefs, setPrefs] = useState<ViewPrefs>({ widths: {}, hidden: [] });
  const [prefsFor, setPrefsFor] = useState<string | null>(null);
  // Read on the client, after the first paint, so the server's HTML and the
  // first render agree; derived in render so a different block gets its own.
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- hydrate stored view preferences once per block
    setPrefs(readPrefs(key));
    setPrefsFor(key);
  }, [key]);
  const save = (next: ViewPrefs) => {
    setPrefs(next);
    if (prefsFor === key) writePrefs(key, next);
  };

  const [sort, setSort] = useState<Sort>(null);
  const [limit, setLimit] = useState(PAGE_ROWS);
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);
  const tableRef = useRef<HTMLTableElement>(null);

  useEffect(() => {
    if (!menuOpen) return;
    const onDown = (e: PointerEvent) => {
      if (!menuRef.current?.contains(e.target as Node)) setMenuOpen(false);
    };
    window.addEventListener("pointerdown", onDown);
    return () => window.removeEventListener("pointerdown", onDown);
  }, [menuOpen]);

  // Column 0 is the file, unless the query asked for none; the rest are the
  // query's own columns.
  const headers = [...(result.withoutId ? [] : [t("dv.file")]), ...result.columns];
  const offset = result.withoutId ? 0 : 1;
  const visible = headers.map((_, i) => i).filter((i) => !prefs.hidden.includes(i));
  const cellValue = (row: ResultRow, col: number): Value =>
    col < offset ? (row.page.file.name as string) : row.cells[col - offset] ?? null;

  const sortRows = (rows: ResultRow[]) => {
    if (!sort) return rows;
    const out = rows.slice();
    out.sort((a, b) => {
      const c = sortCompare(cellValue(a, sort.col), cellValue(b, sort.col));
      return sort.desc ? -c : c;
    });
    return out;
  };

  const clickSort = (col: number) =>
    setSort((s) => (!s || s.col !== col ? { col, desc: false } : !s.desc ? { col, desc: true } : null));

  const fixed = Object.keys(prefs.widths).length > 0;

  const startResize = (col: number, e: React.PointerEvent) => {
    e.preventDefault();
    e.stopPropagation();
    const table = tableRef.current;
    if (!table) return;
    // From the widths the columns are drawn at now, so the first drag does
    // not snap every other column to some default.
    const ths = Array.from(table.querySelectorAll<HTMLTableCellElement>("thead th"));
    const base: Record<number, number> = { ...prefs.widths };
    ths.forEach((th) => {
      const c = Number(th.dataset.col);
      if (base[c] === undefined) base[c] = Math.round(th.getBoundingClientRect().width);
    });
    const startX = e.clientX;
    const startW = base[col];
    const target = e.currentTarget as HTMLElement;
    target.setPointerCapture(e.pointerId);
    let latest = base;
    const onMove = (ev: PointerEvent) => {
      latest = { ...base, [col]: Math.max(56, Math.round(startW + ev.clientX - startX)) };
      setPrefs((p) => ({ ...p, widths: latest }));
    };
    const onUp = () => {
      target.removeEventListener("pointermove", onMove);
      target.removeEventListener("pointerup", onUp);
      target.removeEventListener("pointercancel", onUp);
      save({ ...prefs, widths: latest });
    };
    target.addEventListener("pointermove", onMove);
    target.addEventListener("pointerup", onUp);
    target.addEventListener("pointercancel", onUp);
  };

  const toggleColumn = (col: number) => {
    const hidden = prefs.hidden.includes(col) ? prefs.hidden.filter((c) => c !== col) : [...prefs.hidden, col];
    // Never every column: a table with none is not a view of anything.
    if (hidden.length >= headers.length) return;
    save({ ...prefs, hidden });
  };

  const totalWidth = visible.reduce((w, c) => w + (prefs.widths[c] ?? 0), 0);
  const parts = take(result.groups, (g) => sortRows(g.rows), limit);

  return (
    <div>
      <div className="flex items-center justify-end gap-1 px-2 pt-1.5">
        <div ref={menuRef} className="relative">
          <button
            type="button"
            onClick={() => setMenuOpen((v) => !v)}
            aria-expanded={menuOpen}
            className="rounded-md px-2 py-0.5 text-[11px] text-ink-muted transition hover:bg-fill hover:text-zinc-800 dark:hover:text-zinc-200"
          >
            {t("dv.columns")}
            {prefs.hidden.length > 0 && <span className="ml-1 tabular-nums">({visible.length}/{headers.length})</span>}
          </button>
          {menuOpen && (
            <div className="wsd-glass wsd-glass-thick wsd-glass-lift absolute right-0 top-full z-20 mt-1 min-w-44 rounded-lg border p-1 text-sm">
              {headers.map((h, i) => (
                <label key={i} className="flex cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 hover:bg-fill/70">
                  <input
                    type="checkbox"
                    checked={!prefs.hidden.includes(i)}
                    onChange={() => toggleColumn(i)}
                    className="accent-[var(--wsd-accent)]"
                  />
                  <span className="truncate">{h}</span>
                </label>
              ))}
              {(prefs.hidden.length > 0 || fixed) && (
                <button
                  type="button"
                  onClick={() => {
                    save({ widths: {}, hidden: [] });
                    setMenuOpen(false);
                  }}
                  className="mt-1 w-full rounded-md border-t border-zinc-200/70 px-2 py-1.5 text-left text-xs text-ink-dim hover:bg-fill/70 dark:border-zinc-800"
                >
                  {t("dv.resetColumns")}
                </button>
              )}
            </div>
          )}
        </div>
      </div>
      <div className="overflow-x-auto">
        <table
          ref={tableRef}
          className="wsd-dv-table w-full border-collapse text-sm"
          style={fixed ? { tableLayout: "fixed", width: Math.max(totalWidth, 0) || undefined, minWidth: "100%" } : undefined}
        >
          {fixed && (
            <colgroup>
              {visible.map((c) => (
                <col key={c} style={{ width: prefs.widths[c] }} />
              ))}
            </colgroup>
          )}
          <thead>
            <tr>
              {visible.map((c) => {
                const active = sort?.col === c;
                return (
                  <th
                    key={c}
                    data-col={c}
                    scope="col"
                    aria-sort={active ? (sort!.desc ? "descending" : "ascending") : "none"}
                    className="relative select-none border-b border-line-subtle px-3 py-1.5 text-left text-xs font-semibold text-ink-detail"
                  >
                    <button
                      type="button"
                      onClick={() => clickSort(c)}
                      className="flex max-w-full items-center gap-1 truncate hover:text-ink-strong"
                    >
                      <span className="truncate">{headers[c]}</span>
                      <span aria-hidden className={`inline-flex ${active ? "opacity-100" : "opacity-0"}`}>
                        <SortIcon desc={!!(active && sort!.desc)} />
                      </span>
                    </button>
                    <span
                      role="separator"
                      aria-orientation="vertical"
                      aria-label={t("dv.resize", { name: headers[c] })}
                      onPointerDown={(e) => startResize(c, e)}
                      className="absolute inset-y-0 -right-1 z-10 w-2 cursor-col-resize touch-none after:absolute after:inset-y-1 after:left-1/2 after:w-px after:bg-transparent hover:after:bg-[var(--wsd-accent)]"
                    />
                  </th>
                );
              })}
            </tr>
          </thead>
          {parts.map(({ section: group, rows }, gi) => {
            return (
              <tbody key={gi}>
                {result.grouped && (
                  <tr>
                    <th
                      colSpan={visible.length}
                      scope="rowgroup"
                      className="bg-zinc-50/80 px-3 py-1 text-left text-xs font-semibold text-ink-muted dark:bg-zinc-800/40"
                    >
                      {groupTitle(result, group.key)} <span className="font-normal tabular-nums">({group.rows.length})</span>
                    </th>
                  </tr>
                )}
                {rows.map((row, ri) => (
                  <tr
                    key={`${row.page.path}:${ri}`}
                    // The whole row leads to its note — a table WITHOUT ID has
                    // no file column to click — unless the click was on a link
                    // of its own or ended a selection.
                    onClick={(e) => {
                      if ((e.target as Element).closest("a, button")) return;
                      if (!window.getSelection()?.isCollapsed) return;
                      router.push(noteHref(scope.owner, scope.repo, row.page.path));
                    }}
                    className="cursor-pointer border-b border-zinc-100 last:border-b-0 hover:bg-zinc-50/80 dark:border-zinc-800/60 dark:hover:bg-zinc-800/40"
                  >
                    {visible.map((c) => (
                      <td key={c} className="overflow-hidden px-3 py-1.5 align-top [overflow-wrap:anywhere]">
                        {c < offset ? (
                          <NoteLink page={row.page} scope={scope} />
                        ) : (
                          <Cell value={row.cells[c - offset] ?? null} pages={pages} scope={scope} />
                        )}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            );
          })}
        </table>
      </div>
      <ShowMore hidden={result.total - limit} onMore={() => setLimit((n) => n + PAGE_ROWS)} />
    </div>
  );
}
