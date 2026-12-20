"use client";

// A ```base block drawn as a database view (#865): the notes it chooses as a
// table, a board, a calendar or a gallery, edited in place. Every edit is one
// key of one note's frontmatter (lib/markdown/frontmatter-key.ts, which leaves
// the rest of the block as it was), saved as one write of that note — one
// commit on a GitHub workspace. The view changes at once and goes back, with a
// message, when the save is refused.
//
// The logic with no DOM — reading the block, choosing the notes, laying them
// out — is lib/database/base.ts.

import Link from "next/link";
import { useCallback, useMemo, useRef, useState, type DragEvent, type ReactNode } from "react";

import { useDataviewScope, type DataviewScope } from "@/components/dataview-block";
import { useLocale, useT } from "@/components/i18n";
import { useToast } from "@/components/toast";
import { useWorkspaceNotes } from "@/components/use-workspace-notes";
import { storageKey } from "@/lib/branding";
import {
  BASE_VIEWS,
  NO_VALUE,
  boardColumns,
  columnsFor,
  dayOf,
  monthGrid,
  moveDay,
  parseBaseSpec,
  rowsFor,
  sortRows,
  yamlScalar,
  type BaseRow,
  type BaseSpec,
  type BaseView,
} from "@/lib/database/base";
import { setFrontmatterKey } from "@/lib/markdown/frontmatter-key";
import { backendFor } from "@/lib/workspace/backend";
import { saveDraft, updateNote, type SaveNoteError } from "@/lib/workspace/save-note";
import { updateIndexedNote } from "@/lib/workspace/search-index";
import { noteHref } from "@/lib/workspace/workspace-ref";

/** The ```base code element: the view where views may render, the code elsewhere. */
export function BaseCode({ source, fallback }: { source: string; fallback: ReactNode }) {
  const scope = useDataviewScope();
  return scope?.enabled ? <BaseBlock source={source} scope={scope} /> : <>{fallback}</>;
}

/** Field values set here and not yet seen in the notes: key → value (null = removed). */
type Pending = Record<string, string | null>;

function viewKey(path: string, source: string): string {
  let h = 0;
  for (let i = 0; i < source.length; i++) h = (Math.imul(31, h) + source.charCodeAt(i)) | 0;
  return storageKey(`base-view:${path}:${(h >>> 0).toString(36)}`);
}

function savedView(key: string): BaseView | null {
  if (typeof window === "undefined") return null;
  try {
    const saved = localStorage.getItem(key) as BaseView | null;
    return saved && BASE_VIEWS.includes(saved) ? saved : null;
  } catch {
    return null;
  }
}

/** How long a value set here outlasts its save, by when the notes carry it. */
const SETTLE_MS = 4000;

function errorText(e: unknown, fallback: string): string {
  if (e instanceof Error) return e.message;
  const err = e as Partial<SaveNoteError> | null;
  if (err && typeof err === "object" && typeof err.error === "string") return err.error;
  return fallback;
}

function folderOf(path: string): string {
  const i = path.lastIndexOf("/");
  return i < 0 ? "" : path.slice(0, i);
}

const SAFE_NAME = /^[^/\\:*?"<>|#^[\]]+$/;

function BaseBlock({ source, scope }: { source: string; scope: DataviewScope }) {
  const t = useT();
  const toast = useToast();
  const spec = useMemo(() => parseBaseSpec(source), [source]);
  const { notes, loading, error } = useWorkspaceNotes(scope.owner, scope.repo, scope.gitRef);
  const writable = !scope.readOnly;

  // The view chosen here, per device: the block's `view:` is where it starts.
  const key = viewKey(scope.path, source);
  const [chosen, setChosen] = useState<{ key: string; view: BaseView } | null>(null);
  const view = chosen?.key === key ? chosen.view : (savedView(key) ?? spec.view);
  const choose = (v: BaseView) => {
    setChosen({ key, view: v });
    try {
      if (v === spec.view) localStorage.removeItem(key);
      else localStorage.setItem(key, v);
    } catch {
      /* private mode: the choice lasts until reload */
    }
  };

  const [pending, setPending] = useState<Record<string, Pending>>({});
  const [created, setCreated] = useState<{ path: string; content: string }[]>([]);
  const queue = useRef(new Map<string, Promise<unknown>>());

  // A value set here shows at once and stays shown until a moment after its
  // save (SETTLE_MS). A refused save takes it back at once.
  const dropPending = useCallback((path: string, field: string, value?: string | null) => {
    setPending((cur) => {
      const mine = cur[path];
      if (!mine || !(field in mine) || (value !== undefined && mine[field] !== value)) return cur;
      const left = { ...mine };
      delete left[field];
      const out = { ...cur };
      if (Object.keys(left).length) out[path] = left;
      else delete out[path];
      return out;
    });
  }, []);

  const rows = useMemo(() => {
    if (!notes) return null;
    const known = new Set(notes.map((n) => n.path));
    const all = [...notes, ...created.filter((c) => !known.has(c.path))];
    const base = rowsFor(all, spec, scope.path);
    const merged = base.map((r) => {
      const p = pending[r.path];
      if (!p) return r;
      const fields = { ...r.fields };
      for (const [k, v] of Object.entries(p)) {
        if (v === null) delete fields[k];
        else fields[k] = v;
      }
      return { ...r, fields };
    });
    return Object.keys(pending).length ? sortRows(merged, spec.sort) : merged;
  }, [notes, created, spec, scope.path, pending]);

  const target = useMemo(
    () => ({ owner: scope.owner, repo: scope.repo, branch: scope.gitRef }),
    [scope.owner, scope.repo, scope.gitRef],
  );

  /** Set (or with null, remove) one frontmatter key of one note. */
  const setField = useCallback(
    (row: BaseRow, field: string, value: string | null) => {
      if (!writable) return;
      const clean = value === null || value.trim() === "" ? null : value.trim();
      if ((row.fields[field] ?? null) === clean) return;
      setPending((cur) => ({ ...cur, [row.path]: { ...cur[row.path], [field]: clean } }));
      const run = async () => {
        const backend = backendFor(scope.owner, scope.repo);
        const file = await backend.readFile(target, row.path);
        const next = setFrontmatterKey(file.content, field, clean === null ? null : yamlScalar(clean));
        if (next === file.content) return;
        const res = await updateNote({
          ...target,
          path: row.path,
          content: next,
          message: t("db.commit", { key: field, name: row.name }),
          expectedSha: file.sha,
        });
        if (backend.noteList === "index") updateIndexedNote(scope.owner, scope.repo, scope.gitRef, row.path, next, res.sha);
      };
      // One note's writes go one after another, each reading what the last wrote.
      const before = queue.current.get(row.path) ?? Promise.resolve();
      const done = before
        .catch(() => undefined)
        .then(run)
        .then(() => {
          setTimeout(() => dropPending(row.path, field, clean), SETTLE_MS);
        })
        .catch((e: unknown) => {
          dropPending(row.path, field);
          toast?.toast("error", t("db.saveFailed", { name: row.name, reason: errorText(e, "") }).trim());
        });
      queue.current.set(row.path, done);
    },
    [writable, scope.owner, scope.repo, scope.gitRef, target, t, toast, dropPending],
  );

  /** A new note in the view's folder, carrying what puts it in this view. */
  const createNote = useCallback(
    async (name: string, extra: Record<string, string> = {}): Promise<boolean> => {
      const title = name.trim();
      if (!title) return false;
      if (!SAFE_NAME.test(title)) {
        toast?.toast("error", t("db.badName"));
        return false;
      }
      const folder = spec.from[0] ?? folderOf(scope.path);
      const path = folder ? `${folder}/${title}.md` : `${title}.md`;
      let content = "";
      if (spec.type) content = setFrontmatterKey(content, "type", yamlScalar(spec.type));
      if (spec.tags.length) content = setFrontmatterKey(content, "tags", `[${spec.tags.join(", ")}]`);
      for (const [k, v] of Object.entries(extra)) content = setFrontmatterKey(content, k, yamlScalar(v));
      content = `${content}\n`;
      setCreated((cur) => [...cur, { path, content }]);
      try {
        const res = await saveDraft({ ...target, path, content, message: t("db.createCommit", { name: title }) });
        if (backendFor(scope.owner, scope.repo).noteList === "index") {
          updateIndexedNote(scope.owner, scope.repo, scope.gitRef, path, content, res.sha);
        }
        setTimeout(() => setCreated((cur) => cur.filter((c) => c.path !== path)), SETTLE_MS);
        return true;
      } catch (e) {
        setCreated((cur) => cur.filter((c) => c.path !== path));
        const status = (e as Partial<SaveNoteError>)?.status;
        toast?.toast("error", status === 409 || status === 422 ? t("db.exists", { name: title }) : errorText(e, t("db.createFailed")));
        return false;
      }
    },
    [spec, scope.path, scope.owner, scope.repo, scope.gitRef, target, t, toast],
  );

  let body: ReactNode;
  if (!rows) {
    body = error ? (
      <p className="px-3 py-4 text-sm text-ink-muted">{t("dv.unavailable")}</p>
    ) : (
      <p className="px-3 py-4 text-sm text-ink-muted">{t("dv.loading")}</p>
    );
  } else {
    const props = { rows, spec, scope, writable, setField, createNote };
    body =
      view === "board" ? (
        <BoardView {...props} />
      ) : view === "calendar" ? (
        <CalendarView {...props} />
      ) : view === "gallery" ? (
        <GalleryView {...props} />
      ) : (
        <TableView {...props} />
      );
  }

  return (
    <section
      className="wsd-base not-prose my-4 overflow-hidden rounded-xl border border-line-subtle bg-white/60 dark:bg-zinc-900/40"
      aria-label={t("db.label")}
    >
      <header className="flex flex-wrap items-center gap-2 border-b border-zinc-200/80 px-3 py-1.5 text-[11px] text-ink-muted dark:border-zinc-800">
        <span className="font-semibold uppercase tracking-wide">{t("db.label")}</span>
        <span className="rounded-full border border-amber-300/70 px-1.5 py-px text-[10px] text-amber-700 dark:border-amber-700/60 dark:text-amber-400">
          {t("dv.beta")}
        </span>
        <div role="tablist" aria-label={t("db.views")} className="ml-1 flex items-center gap-0.5">
          {BASE_VIEWS.map((v) => (
            <button
              key={v}
              type="button"
              role="tab"
              aria-selected={view === v}
              onClick={() => choose(v)}
              className={`rounded-md px-2 py-0.5 text-[12px] ${
                view === v ? "bg-fill font-medium text-ink" : "hover:bg-fill hover:text-ink"
              }`}
            >
              {t(`db.view.${v}`)}
            </button>
          ))}
        </div>
        <span className="ml-auto flex items-center gap-2">
          {loading && rows && <span className="wsd-dv-pulse" aria-label={t("dv.loading")} />}
          {rows && <span className="tabular-nums">{t("dv.count", { n: rows.length })}</span>}
          {!writable && <span>{t("db.readOnly")}</span>}
        </span>
      </header>
      {spec.problems.length > 0 && (
        <p className="border-b border-amber-200/70 bg-amber-50/60 px-3 py-1 text-[12px] text-amber-800 dark:border-amber-900/50 dark:bg-amber-950/30 dark:text-amber-300">
          {t("db.problems", { lines: spec.problems.join(" / ") })}
        </p>
      )}
      {body}
    </section>
  );
}

type ViewProps = {
  rows: BaseRow[];
  spec: BaseSpec;
  scope: DataviewScope;
  writable: boolean;
  setField: (row: BaseRow, field: string, value: string | null) => void;
  createNote: (name: string, extra?: Record<string, string>) => Promise<boolean>;
};

function NoteLink({ row, scope, className }: { row: BaseRow; scope: DataviewScope; className?: string }) {
  return (
    <Link
      href={noteHref(scope.owner, scope.repo, row.path)}
      className={className ?? "font-medium text-ink underline-offset-2 hover:underline"}
      draggable={false}
    >
      {row.icon && <span className="mr-1">{row.icon}</span>}
      {row.name}
    </Link>
  );
}

/** A value that turns into a text box on click, and saves on Enter or leaving it. */
function EditableValue({
  value,
  label,
  editable,
  onSave,
}: {
  value: string;
  label: string;
  editable: boolean;
  onSave: (value: string) => void;
}) {
  const t = useT();
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(value);
  if (!editable) {
    return <span className="block min-h-[1.5em] whitespace-pre-wrap break-words">{value}</span>;
  }
  if (editing) {
    return (
      <input
        autoFocus
        aria-label={label}
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && !e.nativeEvent.isComposing) {
            e.preventDefault();
            setEditing(false);
            onSave(draft);
          } else if (e.key === "Escape") {
            e.preventDefault();
            setEditing(false);
          }
        }}
        onBlur={() => {
          setEditing(false);
          onSave(draft);
        }}
        className="w-full rounded border border-[var(--wsd-accent)] bg-white px-1 py-0.5 text-sm outline-none dark:bg-zinc-900"
      />
    );
  }
  return (
    <button
      type="button"
      onClick={() => {
        setDraft(value);
        setEditing(true);
      }}
      title={t("db.editCell")}
      aria-label={`${label}: ${value || t("db.empty")}`}
      className="block min-h-[1.5em] w-full rounded px-1 text-left hover:bg-fill"
    >
      {value || <span className="text-ink-quiet">—</span>}
    </button>
  );
}

/** "+ New": a name box that makes a note in the view. */
function NewNote({
  onCreate,
  compact,
}: {
  onCreate: (name: string) => Promise<boolean>;
  compact?: boolean;
}) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  if (!open) {
    return (
      <button
        type="button"
        onClick={() => setOpen(true)}
        className={`text-left text-ink-muted hover:bg-fill hover:text-ink ${compact ? "w-full rounded-md px-2 py-1 text-[12px]" : "w-full px-3 py-1.5 text-sm"}`}
      >
        + {t("db.new")}
      </button>
    );
  }
  const submit = async () => {
    if (busy) return;
    if (!name.trim()) {
      setOpen(false);
      return;
    }
    setBusy(true);
    const ok = await onCreate(name);
    setBusy(false);
    if (ok) {
      setName("");
      setOpen(false);
    }
  };
  return (
    <form
      className={compact ? "px-1 py-1" : "px-3 py-1.5"}
      onSubmit={(e) => {
        e.preventDefault();
        void submit();
      }}
    >
      <input
        autoFocus
        value={name}
        disabled={busy}
        aria-label={t("db.newName")}
        placeholder={t("db.newName")}
        onChange={(e) => setName(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Escape") {
            setName("");
            setOpen(false);
          }
        }}
        onBlur={() => {
          if (!name.trim()) setOpen(false);
        }}
        className="w-full rounded border border-line-control bg-white px-2 py-1 text-sm outline-none focus:border-[var(--wsd-accent)] dark:bg-zinc-900"
      />
    </form>
  );
}

function TableView({ rows, spec, scope, writable, setField, createNote }: ViewProps) {
  const t = useT();
  const columns = useMemo(() => columnsFor(rows, spec), [rows, spec]);
  return (
    <div className="overflow-x-auto">
      <table className="w-full border-collapse text-sm">
        <thead>
          <tr className="text-left text-[12px] text-ink-muted">
            <th className="border-b border-zinc-200/80 px-3 py-1.5 font-medium dark:border-zinc-800">{t("db.name")}</th>
            {columns.map((c) => (
              <th key={c} className="border-b border-zinc-200/80 px-2 py-1.5 font-medium dark:border-zinc-800">
                {c}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.length === 0 && (
            <tr>
              <td colSpan={columns.length + 1} className="px-3 py-3 text-ink-muted">
                {t("db.emptyView")}
              </td>
            </tr>
          )}
          {rows.map((row) => (
            <tr key={row.path} className="align-top hover:bg-fill/40">
              <td className="border-b border-zinc-100 px-3 py-1 dark:border-zinc-800/60">
                <NoteLink row={row} scope={scope} />
              </td>
              {columns.map((c) => (
                <td key={c} className="border-b border-zinc-100 px-1 py-1 dark:border-zinc-800/60">
                  <EditableValue
                    value={row.fields[c] ?? ""}
                    label={`${row.name} ${c}`}
                    editable={writable && !row.listKeys.includes(c)}
                    onSave={(v) => setField(row, c, v)}
                  />
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      {writable && <NewNote onCreate={(name) => createNote(name)} />}
    </div>
  );
}

const DRAG_TYPE = "application/x-axisnote-base-row";

function dragStart(e: DragEvent, row: BaseRow) {
  e.dataTransfer.setData(DRAG_TYPE, row.path);
  e.dataTransfer.setData("text/plain", row.name);
  e.dataTransfer.effectAllowed = "move";
}

function useDropTarget(onDrop: (path: string) => void, enabled: boolean) {
  const [over, setOver] = useState(false);
  if (!enabled) return { over: false, props: {} };
  return {
    over,
    props: {
      onDragOver: (e: DragEvent) => {
        if (!e.dataTransfer.types.includes(DRAG_TYPE)) return;
        e.preventDefault();
        e.dataTransfer.dropEffect = "move";
        setOver(true);
      },
      onDragLeave: (e: DragEvent) => {
        if (!(e.currentTarget as Node).contains(e.relatedTarget as Node | null)) setOver(false);
      },
      onDrop: (e: DragEvent) => {
        const path = e.dataTransfer.getData(DRAG_TYPE);
        setOver(false);
        if (!path) return;
        e.preventDefault();
        onDrop(path);
      },
    },
  };
}

function BoardView({ rows, spec, scope, writable, setField, createNote }: ViewProps) {
  const t = useT();
  const columns = useMemo(() => boardColumns(rows, spec), [rows, spec]);
  const fields = useMemo(() => columnsFor(rows, spec, 3).filter((f) => f !== spec.group), [rows, spec]);
  const label = (v: string) => (v === NO_VALUE ? t("db.none", { field: spec.group }) : v);
  const moveTo = (row: BaseRow, value: string) => setField(row, spec.group, value === NO_VALUE ? null : value);
  return (
    <div className="flex gap-2 overflow-x-auto p-2" aria-label={t("db.boardBy", { field: spec.group })}>
      {columns.map((col) => (
        <BoardColumn
          key={col.value}
          title={label(col.value)}
          value={col.value}
          count={col.rows.length}
          writable={writable}
          onDropRow={(path) => {
            const row = rows.find((r) => r.path === path);
            if (row && (row.fields[spec.group]?.trim() || NO_VALUE) !== col.value) moveTo(row, col.value);
          }}
          onCreate={(name) => createNote(name, col.value === NO_VALUE ? {} : { [spec.group]: col.value })}
        >
          {col.rows.map((row) => (
            <article
              key={row.path}
              draggable={writable}
              onDragStart={(e) => dragStart(e, row)}
              data-path={row.path}
              className="group rounded-lg border border-line-subtle bg-white p-2 text-sm shadow-sm dark:bg-zinc-900"
            >
              <NoteLink row={row} scope={scope} />
              {fields.map((f) =>
                row.fields[f] ? (
                  <p key={f} className="mt-0.5 truncate text-[12px] text-ink-muted">
                    <span className="text-ink-quiet">{f}: </span>
                    {row.fields[f]}
                  </p>
                ) : null,
              )}
              {writable && (
                <select
                  aria-label={t("db.moveTo", { name: row.name })}
                  value={row.fields[spec.group]?.trim() || NO_VALUE}
                  onChange={(e) => moveTo(row, e.target.value)}
                  className="mt-1 w-full rounded border border-line-subtle bg-transparent px-1 py-0.5 text-[12px] text-ink-muted opacity-0 focus:opacity-100 group-hover:opacity-100"
                >
                  {columns.map((c) => (
                    <option key={c.value} value={c.value}>
                      {label(c.value)}
                    </option>
                  ))}
                </select>
              )}
            </article>
          ))}
        </BoardColumn>
      ))}
    </div>
  );
}

function BoardColumn({
  title,
  value,
  count,
  writable,
  onDropRow,
  onCreate,
  children,
}: {
  title: string;
  value: string;
  count: number;
  writable: boolean;
  onDropRow: (path: string) => void;
  onCreate: (name: string) => Promise<boolean>;
  children: ReactNode;
}) {
  const drop = useDropTarget(onDropRow, writable);
  return (
    <section
      {...drop.props}
      data-column={value}
      aria-label={title}
      className={`flex w-60 shrink-0 flex-col gap-1.5 rounded-lg p-1.5 ${
        drop.over ? "bg-[color-mix(in_srgb,var(--wsd-accent)_12%,transparent)] ring-1 ring-[var(--wsd-accent)]" : "bg-fill/60"
      }`}
    >
      <h4 className="m-0 flex items-center gap-1.5 px-1 text-[12px] font-semibold text-ink-muted">
        <span className="truncate">{title}</span>
        <span className="font-normal tabular-nums text-ink-quiet">{count}</span>
      </h4>
      {children}
      {writable && <NewNote compact onCreate={onCreate} />}
    </section>
  );
}

function todayIso(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

function CalendarView({ rows, spec, scope, writable, setField }: ViewProps) {
  const t = useT();
  const locale = useLocale();
  const today = todayIso();
  const [cursor, setCursor] = useState(() => {
    const d = new Date();
    return { year: d.getFullYear(), month: d.getMonth() };
  });
  const weeks = useMemo(() => monthGrid(cursor.year, cursor.month), [cursor]);
  const byDay = useMemo(() => {
    const m = new Map<string, BaseRow[]>();
    for (const r of rows) {
      const d = dayOf(r.fields[spec.date]);
      if (!d) continue;
      if (!m.has(d)) m.set(d, []);
      m.get(d)!.push(r);
    }
    return m;
  }, [rows, spec.date]);
  const undated = rows.filter((r) => !dayOf(r.fields[spec.date]));
  const monthLabel = new Intl.DateTimeFormat(locale, { year: "numeric", month: "long" }).format(
    new Date(cursor.year, cursor.month, 1),
  );
  const step = (n: number) =>
    setCursor((c) => {
      const d = new Date(c.year, c.month + n, 1);
      return { year: d.getFullYear(), month: d.getMonth() };
    });
  const weekdays = t("db.weekdays").split(",");
  const monthPrefix = `${cursor.year}-${String(cursor.month + 1).padStart(2, "0")}`;
  return (
    <div className="p-2">
      <div className="mb-2 flex items-center gap-1 text-sm">
        <button type="button" onClick={() => step(-1)} aria-label={t("db.prevMonth")} className="rounded px-2 py-0.5 hover:bg-fill">
          ‹
        </button>
        <span className="min-w-[8em] text-center font-medium" aria-live="polite">
          {monthLabel}
        </span>
        <button type="button" onClick={() => step(1)} aria-label={t("db.nextMonth")} className="rounded px-2 py-0.5 hover:bg-fill">
          ›
        </button>
        <button
          type="button"
          onClick={() => {
            const d = new Date();
            setCursor({ year: d.getFullYear(), month: d.getMonth() });
          }}
          className="ml-1 rounded border border-line-subtle px-2 py-0.5 text-[12px] hover:bg-fill"
        >
          {t("db.today")}
        </button>
        <span className="ml-auto text-[12px] text-ink-muted">{t("db.calendarBy", { field: spec.date })}</span>
      </div>
      <div className="grid grid-cols-7 gap-px overflow-hidden rounded-lg border border-line-subtle bg-line-subtle text-[12px]" role="grid">
        {weekdays.map((w) => (
          <div key={w} role="columnheader" className="bg-fill/80 px-1.5 py-1 text-center font-medium text-ink-muted">
            {w}
          </div>
        ))}
        {weeks.flat().map((day) => (
          <CalendarDay
            key={day}
            day={day}
            inMonth={day.startsWith(monthPrefix)}
            isToday={day === today}
            writable={writable}
            onDropRow={(path) => {
              const row = rows.find((r) => r.path === path);
              if (row && dayOf(row.fields[spec.date]) !== day) setField(row, spec.date, moveDay(row.fields[spec.date], day));
            }}
          >
            {(byDay.get(day) ?? []).map((row) => (
              <div
                key={row.path}
                draggable={writable}
                onDragStart={(e) => dragStart(e, row)}
                data-path={row.path}
                className="truncate rounded bg-[color-mix(in_srgb,var(--wsd-accent)_14%,transparent)] px-1 py-px"
              >
                <NoteLink row={row} scope={scope} className="text-ink hover:underline" />
              </div>
            ))}
          </CalendarDay>
        ))}
      </div>
      {undated.length > 0 && (
        <details className="mt-2 text-[12px] text-ink-muted">
          <summary className="cursor-pointer">{t("db.undated", { n: undated.length, field: spec.date })}</summary>
          <ul className="mt-1 flex flex-wrap gap-1">
            {undated.map((row) => (
              <li
                key={row.path}
                draggable={writable}
                onDragStart={(e) => dragStart(e, row)}
                data-path={row.path}
                className="rounded border border-line-subtle px-1.5 py-px"
              >
                <NoteLink row={row} scope={scope} className="text-ink hover:underline" />
              </li>
            ))}
          </ul>
          {writable && <p className="mt-1 text-ink-quiet">{t("db.undatedHint")}</p>}
        </details>
      )}
    </div>
  );
}

function CalendarDay({
  day,
  inMonth,
  isToday,
  writable,
  onDropRow,
  children,
}: {
  day: string;
  inMonth: boolean;
  isToday: boolean;
  writable: boolean;
  onDropRow: (path: string) => void;
  children: ReactNode;
}) {
  const drop = useDropTarget(onDropRow, writable);
  return (
    <div
      {...drop.props}
      role="gridcell"
      data-day={day}
      aria-label={day}
      className={`flex min-h-[5.5rem] min-w-0 flex-col gap-0.5 p-1 ${
        drop.over ? "bg-[color-mix(in_srgb,var(--wsd-accent)_12%,white)] dark:bg-zinc-800" : inMonth ? "bg-white dark:bg-zinc-900" : "bg-fill/70"
      }`}
    >
      <span
        className={`self-end tabular-nums ${
          isToday ? "rounded-full bg-[var(--wsd-accent)] px-1.5 text-white" : inMonth ? "text-ink-muted" : "text-ink-quiet"
        }`}
      >
        {Number(day.slice(8))}
      </span>
      {children}
    </div>
  );
}

function GalleryView({ rows, spec, scope, writable, createNote }: ViewProps) {
  const t = useT();
  const fields = useMemo(() => columnsFor(rows, spec, 3), [rows, spec]);
  return (
    <div className="grid grid-cols-[repeat(auto-fill,minmax(12rem,1fr))] gap-2 p-2">
      {rows.length === 0 && <p className="col-span-full px-1 py-2 text-sm text-ink-muted">{t("db.emptyView")}</p>}
      {rows.map((row) => (
        <Link
          key={row.path}
          href={noteHref(scope.owner, scope.repo, row.path)}
          className="flex flex-col gap-1 rounded-lg border border-line-subtle bg-white p-3 text-sm shadow-sm transition hover:border-[var(--wsd-accent)] dark:bg-zinc-900"
        >
          {row.icon && <span className="text-2xl leading-none">{row.icon}</span>}
          <span className="font-medium text-ink">{row.name}</span>
          {row.excerpt && <span className="line-clamp-3 text-[12px] text-ink-muted">{row.excerpt}</span>}
          {fields.map((f) =>
            row.fields[f] ? (
              <span key={f} className="truncate text-[12px] text-ink-muted">
                <span className="text-ink-quiet">{f}: </span>
                {row.fields[f]}
              </span>
            ) : null,
          )}
        </Link>
      ))}
      {writable && (
        <div className="flex items-start rounded-lg border border-dashed border-line-subtle">
          <NewNote compact onCreate={(name) => createNote(name)} />
        </div>
      )}
    </div>
  );
}
