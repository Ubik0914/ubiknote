"use client";

// The workspace home above the note list: what was being worked on, what is
// pinned, what is waiting to be sorted, and a few figures about the
// workspace. Every section reads data the app already has or records on its
// own (components/home/use-home-data.ts) — nothing is labelled by hand — and
// a section with nothing to show is not drawn.
//
// Not every section is the same size. What is reached for most — capturing a
// note, going back to the last one — is first and widest; the figures and the
// rediscovery lists follow in narrower columns. Which are shown, and in what
// order, is chosen in Settings → Home (components/settings/home-settings.tsx),
// per device.

import Link from "next/link";
import { useDeferredValue, useEffect, useMemo, useState, type ReactNode } from "react";

import { ActivityHeatmap } from "@/components/home/activity-heatmap";
import {
  Expandable,
  HeadingCount,
  HomeSection,
  NoteRow,
  NoteRowIcon,
  useRelativeTime,
} from "@/components/home/home-parts";
import { HOME_SECTIONS, SECTION_TITLE as TITLE, isSectionId, type SectionId } from "@/components/home/home-sections";
import { FigureSkeleton, RowsSkeleton } from "@/components/home/home-skeleton";
import { useNoteMenu } from "@/components/home/note-menu";
import { QuickCapture } from "@/components/home/quick-capture";
import {
  invalidateHomeData,
  useActivity,
  useHomeRecord,
  useNoteDates,
} from "@/components/home/use-home-data";
import { useLocale, useT } from "@/components/i18n";
import type { MessageKey } from "@/lib/i18n/messages";
import {
  categoryStats,
  inboxNotes,
  noteStats,
  pinnedNotes,
  randomNote,
  recentlyUpdated,
  recentlyViewed,
  relatedNotes,
  staleNotes,
  type RelatedReason,
} from "@/lib/workspace/home-data";
import { dayKey } from "@/lib/workspace/home-store";
import type { NotePreview } from "@/lib/workspace/note-preview";
import { noteHref } from "@/lib/workspace/workspace-ref";

const EMPTY_DAYS: Record<string, number> = {};

/** How much of the grid each section takes: wide for the ones used most. */
const SPAN: Partial<Record<SectionId, string>> = {
  capture: "md:col-span-2 lg:col-span-3",
  stats: "md:col-span-2 lg:col-span-3",
  recent: "md:col-span-2 lg:col-span-2",
  activity: "md:col-span-2 lg:col-span-2",
};

const REASON_KEY: Record<RelatedReason, MessageKey> = {
  link: "home.related.link",
  backlink: "home.related.backlink",
  tag: "home.related.tag",
};

export function HomeDashboard({
  owner,
  repo,
  gitRef,
  previews,
  contents,
  readOnly,
  captureOutside = false,
  captureFolder,
  commitMessageFormat,
  showActivity,
}: {
  owner: string;
  repo: string;
  gitRef: string;
  /** The notes the board shows (dot directories already left out). */
  previews: readonly NotePreview[];
  /** Each note's text, for related notes. */
  contents: ReadonlyMap<string, string>;
  readOnly: boolean;
  /** Quick capture is drawn above the dashboard, by the home screen. */
  captureOutside?: boolean;
  captureFolder: string;
  commitMessageFormat: string;
  /** The backend can say when notes were written (not a read-only mirror). */
  showActivity: boolean;
}) {
  const t = useT();
  const noteMenu = useNoteMenu();
  const locale = useLocale();
  const relative = useRelativeTime();
  const { views, pins, layout, ready } = useHomeRecord(owner, repo, HOME_SECTIONS);
  const hidden = useMemo(() => new Set(layout.hidden), [layout.hidden]);
  const shows = (id: SectionId) => !hidden.has(id);

  // The clock, read once the home is on screen rather than during render.
  const [now, setNow] = useState<number | null>(null);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- the time is the client's, not the server render's
    setNow(Date.now());
  }, []);

  const needsDates =
    shows("updated") || shows("stale") || shows("stats") || shows("categories");
  const { value: dates, pending: datesPending } = useNoteDates(owner, repo, needsDates && now !== null);
  const { value: activity, pending: activityPending } = useActivity(
    owner,
    repo,
    gitRef,
    showActivity && shows("activity") && now !== null,
  );

  const pinSet = useMemo(() => new Set(pins), [pins]);
  const takenPaths = useMemo(() => new Set([...contents.keys()].map((p) => p.toLowerCase())), [contents]);
  const recent = useMemo(() => recentlyViewed(previews, views, 12), [previews, views]);
  const pinned = useMemo(() => pinnedNotes(previews, pins), [previews, pins]);
  const inbox = useMemo(() => inboxNotes(previews, captureFolder), [previews, captureFolder]);
  const updated = useMemo(
    () => (dates ? recentlyUpdated(previews, dates.updated, 12) : []),
    [previews, dates],
  );
  const stale = useMemo(
    () =>
      dates && now !== null
        ? staleNotes(previews, views, dates.updated, now, {
            seed: dayKey(now),
            limit: 5,
            undatedAreOld: dates.since !== null,
          })
        : [],
    [previews, views, dates, now],
  );
  const categories = useMemo(
    () => (now !== null ? categoryStats(previews, dates?.updated ?? {}, views, now) : []),
    [previews, dates, views, now],
  );
  const stats = useMemo(
    () =>
      now !== null
        ? noteStats(
            previews,
            dates ?? { updated: {}, created: null, createdPerDay: null, since: null },
            inbox.length,
            now,
          )
        : null,
    [previews, dates, inbox.length, now],
  );

  // Related notes read every note's text; deferred so typing elsewhere on the
  // home never waits for it.
  const relatedBase = recent[0]?.note ?? null;
  const deferredContents = useDeferredValue(contents);
  const related = useMemo(
    () =>
      relatedBase && shows("related")
        ? relatedNotes(relatedBase.path, deferredContents, previews, 6)
        : [],
    // `shows` reads `hidden`.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [relatedBase, deferredContents, previews, hidden],
  );

  const [randomPath, setRandomPath] = useState<string | null>(null);
  const random = useMemo(
    () => previews.find((p) => p.path === randomPath) ?? null,
    [previews, randomPath],
  );
  useEffect(() => {
    if (randomPath === null && previews.length > 0) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- a random pick is the client's
      setRandomPath(randomNote(previews, null)?.path ?? null);
    }
  }, [previews, randomPath]);

  const [expanded, setExpanded] = useState<Partial<Record<SectionId, boolean>>>({});
  const toggle = (id: SectionId) => setExpanded((e) => ({ ...e, [id]: !e[id] }));

  const rowProps = { owner, repo };
  const rows = (id: SectionId, items: { note: NotePreview; meta?: ReactNode }[], initial = 6) => (
    <Expandable
      items={items}
      initial={initial}
      expanded={expanded[id] === true}
      onToggle={() => toggle(id)}
      render={(item) => (
        <NoteRow
          key={item.note.path}
          {...rowProps}
          note={item.note}
          meta={item.meta}
          pinned={pinSet.has(item.note.path)}
        />
      )}
    />
  );

  const dateFormat = useMemo(
    () => new Intl.DateTimeFormat(locale, { year: "numeric", month: "short", day: "numeric" }),
    [locale],
  );

  /** Each section's content, or null when it has nothing to show. */
  const render = (id: SectionId): { aside?: ReactNode; body: ReactNode } | null => {
    switch (id) {
      case "capture":
        // Drawn by the home screen itself when it heads the page.
        if (readOnly || captureOutside) return null;
        return {
          body: (
            <QuickCapture
              owner={owner}
              repo={repo}
              gitRef={gitRef}
              folder={captureFolder}
              commitMessageFormat={commitMessageFormat}
              onSaved={() => invalidateHomeData(owner, repo)}
              takenPaths={takenPaths}
            />
          ),
        };
      case "stats": {
        if (!stats || stats.total === 0) return null;
        // Null while the dates are on their way: the tile is drawn with a
        // placeholder in it, so the grid does not change shape when they land.
        const figures: { label: MessageKey; value: string | null }[] = [
          { label: "home.stats.total", value: String(stats.total) },
        ];
        if (datesPending) {
          figures.push({ label: "home.stats.createdWeek", value: null });
          figures.push({ label: "home.stats.updatedWeek", value: null });
        }
        if (stats.createdThisWeek !== null) {
          figures.push({
            label: "home.stats.createdWeek",
            value: `${stats.createdThisWeek}${stats.createdPartial ? "+" : ""}`,
          });
        }
        if (stats.updatedThisWeek !== null) {
          figures.push({ label: "home.stats.updatedWeek", value: String(stats.updatedThisWeek) });
        }
        if (captureFolder.trim()) figures.push({ label: "home.stats.inbox", value: String(stats.inbox) });
        return { body: <StatsBento figures={figures.map((f) => ({ label: t(f.label), value: f.value }))} /> };
      }
      case "recent":
        if (recent.length === 0) return null;
        return {
          body: rows(
            "recent",
            recent.map(({ note, at }) => ({ note, meta: now !== null ? relative(at, now) : undefined })),
            6,
          ),
        };
      case "pinned":
        if (pinned.length === 0) return null;
        return { aside: <HeadingCount value={pinned.length} />, body: rows("pinned", pinned.map((note) => ({ note })), 8) };
      case "inbox":
        if (inbox.length === 0) return null;
        return {
          aside: <HeadingCount value={inbox.length} />,
          body: rows("inbox", inbox.map((note) => ({ note })), 5),
        };
      case "updated":
        if (updated.length === 0) return datesPending ? { body: <RowsSkeleton count={6} /> } : null;
        return {
          body: rows(
            "updated",
            updated.map(({ note, at }) => ({ note, meta: now !== null ? relative(at, now) : undefined })),
            6,
          ),
        };
      case "activity": {
        if (now === null) return null;
        // The grid is the same shape with or without its counts, so it is
        // drawn at once, empty, and filled in when they arrive.
        if (!activity) {
          return activityPending
            ? { body: <ActivityHeatmap days={EMPTY_DAYS} today={new Date(now)} /> }
            : null;
        }
        const total = Object.values(activity.days).reduce((a, b) => a + b, 0);
        if (total === 0) return null;
        return {
          aside: (
            <span className="text-xs tabular-nums text-ink-faint">
              {t("home.activity.total", { count: total })}
              {activity.truncated ? "+" : ""}
            </span>
          ),
          body: <ActivityHeatmap days={activity.days} today={new Date(now)} />,
        };
      }
      case "random":
        if (!random || previews.length < 2) return null;
        return {
          aside: (
            <button
              type="button"
              onClick={() => setRandomPath(randomNote(previews, random.path)?.path ?? null)}
              className="ml-auto rounded-md px-1.5 py-0.5 text-xs text-ink-muted outline-none hover:bg-fill-soft hover:text-ink-soft focus-visible:ring-2 focus-visible:ring-blue-500/60"
            >
              {t("home.random.again")}
            </button>
          ),
          body: (
            <Link
              {...noteMenu?.(random.path)}
              href={noteHref(owner, repo, random.path)}
              className="block rounded-md px-2 py-1.5 outline-none hover:bg-fill-soft focus-visible:ring-2 focus-visible:ring-blue-500/60"
            >
              <span className="flex min-w-0 items-center gap-1.5 text-sm font-medium text-ink">
                <NoteRowIcon icon={random.icon} />
                <span className="truncate">{random.title}</span>
              </span>
              {random.dir && <span className="block truncate text-xs text-ink-faint">{random.dir}</span>}
              {random.excerpt && random.excerpt !== random.title && (
                <span className="mt-1 line-clamp-3 text-[13px] leading-relaxed text-ink-secondary">
                  {random.excerpt}
                </span>
              )}
            </Link>
          ),
        };
      case "stale":
        if (stale.length === 0) return datesPending ? { body: <RowsSkeleton count={5} /> } : null;
        return {
          body: rows(
            "stale",
            stale.map(({ note, at }) => ({
              note,
              meta: at === null ? t("home.stale.never") : dateFormat.format(new Date(at)),
            })),
            5,
          ),
        };
      case "related":
        if (!relatedBase || related.length === 0) return null;
        return {
          aside: (
            <span className="min-w-0 truncate text-xs text-ink-faint">
              {t("home.related.base", { name: relatedBase.title })}
            </span>
          ),
          body: rows(
            "related",
            related.map(({ note, reasons }) => ({
              note,
              meta: reasons.map((r) => t(REASON_KEY[r])).join(" · "),
            })),
            5,
          ),
        };
      case "categories": {
        if (categories.length < 2) return null;
        const max = categories[0].count;
        const shown = expanded.categories ? categories : categories.slice(0, 6);
        return {
          body: (
            <>
              <ul className="flex flex-col gap-1.5 px-2">
                {shown.map((c) => (
                  <li
                    key={c.name}
                    className="grid grid-cols-[minmax(0,7rem)_1fr_auto] items-center gap-3 text-sm"
                    title={t("home.categories.active", { count: c.active })}
                  >
                    <span className="truncate text-ink-soft">{c.name || t("home.categories.root")}</span>
                    <span className="h-1.5 overflow-hidden rounded-full bg-fill">
                      <span
                        className="block h-full rounded-full bg-ink-faint"
                        style={{ width: `${Math.max(4, (c.count / max) * 100)}%` }}
                      />
                    </span>
                    <span className="text-xs tabular-nums text-ink-muted">{c.count}</span>
                  </li>
                ))}
              </ul>
              {categories.length > 6 && (
                <button
                  type="button"
                  onClick={() => toggle("categories")}
                  aria-expanded={expanded.categories === true}
                  className="mt-1 rounded-md px-2 py-1 text-xs text-ink-muted outline-none hover:text-ink-soft focus-visible:ring-2 focus-visible:ring-blue-500/60"
                >
                  {expanded.categories ? t("home.less") : t("home.more", { count: categories.length })}
                </button>
              )}
            </>
          ),
        };
      }
    }
  };

  if (!ready) return null;

  const visible = layout.order
    .filter(isSectionId)
    .filter((id) => !hidden.has(id))
    .map((id) => ({ id, content: render(id) }))
    .filter((s): s is { id: SectionId; content: NonNullable<ReturnType<typeof render>> } => s.content !== null);

  return (
    <div className="mb-10">
      <div className="grid grid-cols-1 gap-x-8 gap-y-8 [grid-auto-flow:row_dense] md:grid-cols-2 lg:grid-cols-3">
        {visible.map(({ id, content }) => (
          <HomeSection
            key={id}
            id={id}
            title={t(TITLE[id])}
            aside={content.aside}
            className={SPAN[id] ?? ""}
            // The capture panel names itself in its own field.
            // and the figures name themselves in their tiles.
            titleHidden={id === "capture" || id === "stats"}
          >
            {content.body}
          </HomeSection>
        ))}
      </div>
    </div>
  );
}

/**
 * The note counts as a bento grid: the total in the large tile, the counts
 * for this week and the unsorted ones in the smaller tiles beside it. How the
 * smaller tiles split the space depends on how many there are — a backend
 * that cannot date notes has no weekly counts, and there is no unsorted count
 * without a capture folder — so the grid stays filled in every case.
 *
 * Phone: two columns, the total across both and the rest in pairs, the last
 * one widened when it is left alone. From md: four columns over two rows, the
 * total taking a 2×2 block.
 */
function StatsBento({ figures }: { figures: { label: string; value: string | null }[] }) {
  const [total, ...rest] = figures;
  const restSpan = (i: number) => {
    const phone = rest.length % 2 === 1 && i === rest.length - 1 ? "col-span-2" : "";
    const wide =
      rest.length === 1
        ? "md:col-span-2 md:row-span-2"
        : rest.length === 2 || (rest.length === 3 && i === 0)
          ? "md:col-span-2"
          : "";
    // The phone's widening is for a two-column grid only.
    return `${phone} ${wide || (phone ? "md:col-span-1" : "")}`;
  };
  const tile = "flex min-w-0 flex-col justify-between gap-2 rounded-2xl border border-line-subtle bg-fill-soft px-4 py-3";
  return (
    <dl
      className={`grid grid-cols-2 gap-2 md:grid-cols-4 md:gap-3 ${
        rest.length > 0 ? "md:auto-rows-[5rem]" : ""
      }`}
    >
      <div className={`${tile} col-span-2 ${rest.length > 0 ? "md:row-span-2" : "md:col-span-4"}`}>
        <dt className="text-xs text-ink-muted">{total.label}</dt>
        <dd className="text-4xl font-semibold tabular-nums leading-none tracking-tight text-ink-strong md:text-5xl">
          {total.value ?? <FigureSkeleton wide />}
        </dd>
      </div>
      {rest.map((f, i) => (
        <div key={f.label} className={`${tile} ${restSpan(i)}`}>
          <dt className="truncate text-xs text-ink-muted">{f.label}</dt>
          <dd className="text-2xl font-semibold tabular-nums leading-none text-ink-strong">
            {f.value ?? <FigureSkeleton />}
          </dd>
        </div>
      ))}
    </dl>
  );
}
