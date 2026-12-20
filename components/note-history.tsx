"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from "react";

import { HistoryLayoutSwitch } from "@/components/history-layout-switch";
import { useT } from "@/components/i18n";
import { applyHunk, diffLines, diffStats, hunksOf, type DiffLine, type Hunk } from "@/lib/markdown/line-diff";
import { GITHUB_WEB_URL } from "@/lib/github/hosts";
import { apiNoteHistory, apiReadFile, type NoteVersion } from "@/lib/workspace/file-api";
import type { HistoryLayout } from "@/lib/workspace/settings-types";

type Version = NoteVersion;

/** Inline styles written from effects, outside React's render. */
function setStyles(el: HTMLElement | null, styles: Record<string, string>): void {
  if (!el) return;
  for (const [name, value] of Object.entries(styles)) el.style.setProperty(name, value);
}

function relativeTime(iso: string | null): string {
  if (!iso) return "";
  const then = new Date(iso).getTime();
  if (!Number.isFinite(then)) return "";
  const seconds = Math.round((then - Date.now()) / 1000);
  const rtf = new Intl.RelativeTimeFormat(undefined, { numeric: "auto" });
  const steps: [Intl.RelativeTimeFormatUnit, number][] = [
    ["year", 31536000],
    ["month", 2592000],
    ["week", 604800],
    ["day", 86400],
    ["hour", 3600],
    ["minute", 60],
  ];
  for (const [unit, size] of steps) {
    if (Math.abs(seconds) >= size) return rtf.format(Math.round(seconds / size), unit);
  }
  return rtf.format(seconds, "second");
}

/**
 * A note's past versions, from its Git history.
 *
 * Each version is a commit that changed the note (apiNoteHistory), and
 * its text is the note read at that commit. Picking one shows what that
 * version changed — the note before it against the note after it, the way a
 * commit's diff reads on GitHub — or its full text; and it can be restored,
 * which commits that text again as the note's newest version (nothing in the
 * history is lost by going back).
 *
 * Two parts, list and version, one above the other or side by side
 * (`layout`, from Settings → Editing & saving, switchable here).
 */
export function NoteHistory({
  owner,
  repo,
  branch,
  path,
  layout,
  onLayoutChange,
  onRestore,
  currentText,
  onRestorePart,
  onBack,
}: {
  owner: string;
  repo: string;
  branch: string;
  path: string;
  layout: HistoryLayout;
  onLayoutChange: (layout: HistoryLayout) => void;
  onRestore: (content: string, sha: string) => void;
  /** The note as it is now, unsaved edits included, for 今と比べる. */
  currentText?: string;
  /** Saves the note with one passage put back as `sha` had it (#886). */
  onRestorePart?: (content: string, sha: string) => void;
  onBack: () => void;
}) {
  const t = useT();
  const [versions, setVersions] = useState<Version[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [selected, setSelected] = useState(0);
  const [mode, setMode] = useState<"changes" | "compare" | "text">("changes");
  const [texts, setTexts] = useState<Record<string, string | null>>({});
  const [armed, setArmed] = useState(false);
  const listRef = useRef<HTMLUListElement>(null);
  const highlightRef = useRef<HTMLLIElement>(null);

  useEffect(() => {
    let alive = true;
    apiNoteHistory(owner, repo, branch, path, 30)
      .then((commits) => {
        if (alive) setVersions(commits);
      })
      .catch(() => {
        if (alive) setFailed(true);
      });
    return () => {
      alive = false;
    };
  }, [owner, repo, branch, path, attempt]);

  const current = versions?.[selected] ?? null;
  const previous = versions?.[selected + 1] ?? null;

  // The text of a version, read once and kept: the selected one and the one
  // before it, which is what its changes are measured against.
  const need = useMemo(
    () => [current?.sha, previous?.sha].filter((s): s is string => !!s && !(s in texts)),
    [current, previous, texts],
  );
  useEffect(() => {
    if (need.length === 0) return;
    let alive = true;
    for (const sha of need) {
      apiReadFile(owner, repo, sha, path)
        .then((r) => r.content)
        .catch(() => null)
        .then((content) => {
          if (alive) setTexts((m) => ({ ...m, [sha]: content }));
        });
    }
    return () => {
      alive = false;
    };
  }, [need, owner, repo, path]);

  const text = current ? texts[current.sha] : undefined;
  const before = previous ? texts[previous.sha] : versions && current ? "" : undefined;
  const diff = useMemo(() => {
    if (typeof text !== "string" || typeof before !== "string") return undefined;
    return diffLines(before, text);
  }, [text, before]);
  const stats = diff ? diffStats(diff) : null;
  // 今と比べる: the note now against this version, passage by passage.
  const compare = useMemo(() => {
    if (typeof text !== "string" || typeof currentText !== "string") return undefined;
    return diffLines(currentText, text);
  }, [text, currentText]);

  // The highlight is one shape that slides from version to version.
  useEffect(() => {
    const row = listRef.current?.querySelector<HTMLElement>(`[data-idx="${selected}"]`);
    if (!row) return;
    setStyles(highlightRef.current, {
      opacity: "1",
      transform: `translateY(${row.offsetTop}px)`,
      height: `${row.offsetHeight}px`,
    });
  }, [selected, versions, layout]);

  const pick = useCallback((i: number) => {
    setSelected(i);
    setArmed(false);
  }, []);

  const restore = () => {
    if (!current || typeof text !== "string") return;
    if (!armed) {
      setArmed(true);
      return;
    }
    setArmed(false);
    onRestore(text, current.sha);
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <header className="flex shrink-0 items-center gap-2 px-3 pb-2">
        <button
          type="button"
          onClick={onBack}
          aria-label={t("history.back")}
          className="flex h-9 w-9 items-center justify-center rounded-full text-ink-detail transition-colors hover:bg-inverse/10 active:scale-95"
        >
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="m15 18-6-6 6-6" />
          </svg>
        </button>
        <div className="min-w-0 flex-1">
          <h2 className="truncate text-base font-semibold text-ink-strong">
            {t("note.options.history")}
          </h2>
          {versions && versions.length > 0 && (
            <p className="text-xs text-ink-dim">{t("history.versions", { n: versions.length })}</p>
          )}
        </div>
        <HistoryLayoutSwitch value={layout} onChange={onLayoutChange} compact />
      </header>

      {failed ? (
        <div className="wsd-history-state flex flex-1 flex-col items-center justify-center gap-3 p-8 text-center text-sm text-ink-dim">
          {t("history.error")}
          <button
            type="button"
            onClick={() => {
              setFailed(false);
              setVersions(null);
              setAttempt((n) => n + 1);
            }}
            className="rounded-full border border-line-strong px-4 py-1.5 text-ink-label"
          >
            {t("history.retry")}
          </button>
        </div>
      ) : versions === null ? (
        <ul className="flex flex-col gap-2 px-4 py-2" aria-busy="true" aria-label={t("history.loading")}>
          {Array.from({ length: 6 }, (_, i) => (
            <li key={i} className="wsd-shimmer h-14 rounded-2xl" style={{ "--i": i } as CSSProperties} />
          ))}
        </ul>
      ) : versions.length === 0 ? (
        <div className="wsd-history-state flex flex-1 items-center justify-center p-8 text-center text-sm text-ink-dim">
          {t("history.empty")}
        </div>
      ) : (
        <div key={layout} data-layout={layout} className="wsd-history min-h-0 flex-1">
          <ul ref={listRef} className="wsd-history-list relative overflow-y-auto overscroll-contain px-2 py-1">
            <li ref={highlightRef} aria-hidden="true" className="wsd-history-highlight" />
            {versions.map((v, i) => (
              <li
                key={v.sha}
                data-idx={i}
                className="wsd-history-row relative"
                style={{ "--i": Math.min(i, 14) } as CSSProperties}
              >
                <button
                  type="button"
                  onClick={() => pick(i)}
                  aria-current={i === selected}
                  className="flex w-full items-start gap-3 rounded-2xl px-3 py-2.5 text-left transition-[scale] duration-150 active:scale-[0.98]"
                >
                  <span aria-hidden="true" className="wsd-history-dot mt-1.5" data-selected={i === selected || undefined} />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm text-ink">
                      {v.message || v.sha.slice(0, 7)}
                    </span>
                    <span className="mt-0.5 flex items-center gap-1.5 text-xs text-ink-dim">
                      {i === 0 && (
                        <span className="rounded-full bg-[color-mix(in_srgb,var(--wsd-accent)_18%,transparent)] px-1.5 py-px text-[10px] font-medium text-[var(--wsd-accent)]">
                          {t("history.latest")}
                        </span>
                      )}
                      <span className="truncate">{[v.author, relativeTime(v.date)].filter(Boolean).join(" · ")}</span>
                      <code className="ml-auto shrink-0 font-mono text-[10px] text-ink-quiet">{v.sha.slice(0, 7)}</code>
                    </span>
                  </span>
                </button>
              </li>
            ))}
          </ul>

          <section className="wsd-history-preview flex min-h-0 flex-col">
            <div className="flex shrink-0 flex-wrap items-center gap-2 px-3 py-2">
              <div
                role="tablist"
                className={`relative grid ${onRestorePart ? "grid-cols-3" : "grid-cols-2"} rounded-full bg-zinc-900/[0.06] p-0.5 dark:bg-white/[0.08]`}
              >
                <span
                  aria-hidden="true"
                  className={`wsd-segment-thumb absolute inset-y-0.5 left-0.5 ${
                    onRestorePart ? "w-[calc(33.333%-1.4px)]" : "w-[calc(50%-2px)]"
                  } rounded-full bg-white shadow-sm dark:bg-zinc-700`}
                  style={{ translate: `${modes(!!onRestorePart).indexOf(mode) * 100}% 0` }}
                />
                {modes(!!onRestorePart).map((m) => (
                  <button
                    key={m}
                    type="button"
                    role="tab"
                    aria-selected={mode === m}
                    onClick={() => setMode(m)}
                    className={`relative z-10 h-7 rounded-full px-3 text-xs font-medium transition-colors ${
                      mode === m ? "text-zinc-900 dark:text-white" : "text-ink-muted"
                    }`}
                  >
                    {t(m === "changes" ? "history.changes" : m === "compare" ? "history.compare" : "history.text")}
                  </button>
                ))}
              </div>
              {stats && mode === "changes" && (
                <span key={current?.sha} className="wsd-history-stats flex items-center gap-1.5 font-mono text-xs">
                  <span className="text-emerald-600 dark:text-emerald-400">+{stats.added}</span>
                  <span className="text-red-600 dark:text-red-400">−{stats.removed}</span>
                </span>
              )}
              <span className="ml-auto flex items-center gap-1.5">
                {current && (
                  <a
                    href={`${GITHUB_WEB_URL}/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/commit/${current.sha}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="rounded-full px-3 py-1.5 text-xs text-ink-detail transition-colors hover:bg-inverse/10"
                  >
                    {t("history.viewCommit")}
                  </a>
                )}
                {selected > 0 && (
                  <button
                    type="button"
                    onClick={restore}
                    disabled={typeof text !== "string"}
                    data-armed={armed || undefined}
                    className="wsd-history-restore rounded-full bg-[var(--wsd-accent)] px-3.5 py-1.5 text-xs font-semibold text-white shadow-sm transition-[scale,filter] active:scale-95 disabled:opacity-50"
                  >
                    {t(armed ? "history.restore.confirm" : "history.restore")}
                  </button>
                )}
              </span>
            </div>
            <div key={`${current?.sha}:${mode}`} className="wsd-history-body min-h-0 flex-1 overflow-y-auto overscroll-contain px-3 pb-6">
              {mode === "compare" && typeof text === "string" && compare !== undefined ? (
                compare === null ? (
                  <p className="py-6 text-center text-sm text-ink-dim">{t("history.tooLong")}</p>
                ) : (
                  <CompareView
                    lines={compare}
                    onRestore={(next) => current && onRestorePart?.(next, current.sha)}
                  />
                )
              ) : typeof text !== "string" || (mode !== "text" && diff === undefined) ? (
                <div className="flex flex-col gap-2 py-2">
                  {Array.from({ length: 8 }, (_, i) => (
                    <div key={i} className="wsd-shimmer h-3.5 rounded" style={{ width: `${60 + ((i * 37) % 40)}%`, "--i": i } as CSSProperties} />
                  ))}
                </div>
              ) : mode === "text" || diff === null ? (
                <>
                  {mode === "changes" && <p className="mb-2 text-xs text-ink-dim">{t("history.tooLong")}</p>}
                  <pre className="whitespace-pre-wrap break-words font-mono text-[13px] leading-relaxed text-zinc-800 dark:text-zinc-200">
                    {text}
                  </pre>
                </>
              ) : (
                <DiffView lines={diff ?? []} first={!previous && versions.length < 30} />
              )}
            </div>
          </section>
        </div>
      )}
    </div>
  );
}

function modes(withCompare: boolean): ("changes" | "compare" | "text")[] {
  return withCompare ? ["changes", "compare", "text"] : ["changes", "text"];
}

/**
 * The note now against a past version, one passage at a time (#886). Each
 * place they differ shows what the note has now and what the version had,
 * with a button that puts that passage back as the version had it and leaves
 * every other passage as it is now.
 */
function CompareView({ lines, onRestore }: { lines: DiffLine[]; onRestore: (next: string) => void }) {
  const t = useT();
  const hunks = hunksOf(lines);
  if (hunks.length === 0) {
    return <p className="py-6 text-center text-sm text-ink-dim">{t("history.compare.same")}</p>;
  }
  const CONTEXT = 1;
  return (
    <div className="flex flex-col gap-3 py-1">
      <p className="text-xs text-ink-dim">{t("history.compare.help")}</p>
      {hunks.map((h: Hunk, i) => {
        const lead = lines.slice(Math.max(0, h.from - CONTEXT), h.from).filter((l) => l.kind === "same");
        const tail = lines.slice(h.to, h.to + CONTEXT).filter((l) => l.kind === "same");
        const now = lines.slice(h.from, h.to).filter((l) => l.kind === "remove");
        const then = lines.slice(h.from, h.to).filter((l) => l.kind === "add");
        return (
          <div key={`${h.from}-${h.to}`} data-hunk={i} className="rounded-xl border border-line-subtle p-2">
            <div className="font-mono text-[13px] leading-relaxed">
              {lead.map((l, k) => (
                <div key={`a${k}`} className="px-2 text-ink-quiet">{l.text || " "}</div>
              ))}
              {now.map((l, k) => (
                <div key={`n${k}`} data-kind="remove" className="wsd-diff-line flex gap-2 rounded-md px-2">
                  <span aria-hidden="true" className="w-3 shrink-0 select-none text-center opacity-70">−</span>
                  <span className="min-w-0 whitespace-pre-wrap break-words">{l.text || " "}</span>
                </div>
              ))}
              {then.map((l, k) => (
                <div key={`t${k}`} data-kind="add" className="wsd-diff-line flex gap-2 rounded-md px-2">
                  <span aria-hidden="true" className="w-3 shrink-0 select-none text-center opacity-70">+</span>
                  <span className="min-w-0 whitespace-pre-wrap break-words">{l.text || " "}</span>
                </div>
              ))}
              {tail.map((l, k) => (
                <div key={`z${k}`} className="px-2 text-ink-quiet">{l.text || " "}</div>
              ))}
            </div>
            <div className="mt-1 flex justify-end">
              <button
                type="button"
                onClick={() => onRestore(applyHunk(lines, h))}
                className="rounded-full px-3 py-1 text-xs font-medium text-[var(--wsd-accent)] transition-colors hover:bg-[color-mix(in_srgb,var(--wsd-accent)_12%,transparent)]"
              >
                {t(then.length === 0 ? "history.compare.remove" : "history.compare.restore")}
              </button>
            </div>
          </div>
        );
      })}
    </div>
  );
}

/**
 * The changes, folded: unchanged runs longer than a few lines collapse to a
 * marker, so what is left on screen is what the version did.
 */
function DiffView({ lines, first }: { lines: DiffLine[]; first: boolean }) {
  const t = useT();
  const CONTEXT = 2;
  const changedAt = lines.map((l) => l.kind !== "same");
  if (!changedAt.some(Boolean)) {
    return <p className="py-6 text-center text-sm text-ink-dim">{t("history.same")}</p>;
  }
  const keep = lines.map((_, i) => {
    for (let d = -CONTEXT; d <= CONTEXT; d++) if (changedAt[i + d]) return true;
    return false;
  });
  const rows: ({ gap: number } | { line: (typeof lines)[number]; n: number })[] = [];
  let gap = 0;
  lines.forEach((line, i) => {
    if (keep[i]) {
      if (gap) rows.push({ gap });
      gap = 0;
      rows.push({ line, n: i });
    } else gap++;
  });
  if (gap) rows.push({ gap });

  return (
    <div className="font-mono text-[13px] leading-relaxed">
      {first && <p className="mb-2 font-sans text-xs text-ink-dim">{t("history.first")}</p>}
      {rows.map((row, i) =>
        "gap" in row ? (
          <div key={`g${i}`} className="my-1 select-none text-center text-[11px] text-ink-quiet">
            ⋯ {row.gap}
          </div>
        ) : (
          <div
            key={`l${row.n}`}
            data-kind={row.line.kind}
            className="wsd-diff-line flex gap-2 rounded-md px-2"
            style={{ "--i": Math.min(i, 40) } as CSSProperties}
          >
            <span aria-hidden="true" className="w-3 shrink-0 select-none text-center opacity-70">
              {row.line.kind === "add" ? "+" : row.line.kind === "remove" ? "−" : ""}
            </span>
            <span className="min-w-0 whitespace-pre-wrap break-words">{row.line.text || " "}</span>
          </div>
        ),
      )}
    </div>
  );
}
