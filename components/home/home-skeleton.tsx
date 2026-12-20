import type { ReactNode } from "react";

// Loading placeholders for the home, in the shapes of what they stand in for:
// a row is a note icon and a title, the heatmap is its own block, a count is a
// bar in its tile. Lit by the shimmer every skeleton has (`.wsd-skeleton` in
// app/globals.css), which lights each empty block inside it.
//
// A bar on a tile or on the capture bar is `bg-line` rather than
// `bg-fill-strong`: in dark mode the fills are one step, so a fill bar on a
// fill tile would not be seen.
//
// The whole-page one is drawn while the notes are read from the browser's
// index (the first visit's only real wait); the pieces stand in for a single
// section while the backend's dates or activity are on their way.

const ROW_WIDTHS = ["w-2/5", "w-1/2", "w-1/3", "w-3/5", "w-2/5", "w-1/2"];

/** A list of note rows, as NoteRow draws them. */
export function RowsSkeleton({ count = 6 }: { count?: number }) {
  return (
    <ul className="wsd-skeleton flex flex-col" aria-hidden="true">
      {Array.from({ length: count }, (_, i) => (
        <li key={i} className="flex h-8 items-center gap-1.5 px-2">
          <span className="h-[13px] w-[11px] shrink-0 rounded-[3px] bg-fill-strong" />
          <span className={`h-3 rounded bg-fill-strong ${ROW_WIDTHS[i % ROW_WIDTHS.length]}`} />
          <span className="ml-auto h-2.5 w-14 rounded bg-fill" />
        </li>
      ))}
    </ul>
  );
}

/** The activity heatmap's block: a year of weeks, at the grid's own size. */
export function HeatmapSkeleton() {
  return (
    <div className="wsd-skeleton px-2 pb-1" aria-hidden="true">
      <div className="h-[102px] w-full max-w-[676px] rounded-md bg-fill-strong" />
    </div>
  );
}

/** A count still on its way, inside its tile. */
export function FigureSkeleton({ wide = false }: { wide?: boolean }) {
  return (
    <span className="wsd-skeleton block" aria-hidden="true">
      <span className={`block rounded-md bg-line ${wide ? "h-10 w-20 md:h-12" : "h-6 w-10"}`} />
    </span>
  );
}

const TILE = "flex min-w-0 flex-col justify-between gap-2 rounded-2xl border border-line-subtle bg-fill-soft px-4 py-3";

function SectionHeadingSkeleton() {
  return <span className="mx-2 mb-3 block h-2.5 w-20 rounded bg-fill-strong" />;
}

/**
 * The home as a whole before there are notes to show: the capture bar (only
 * where the real one is not already drawn — before the layout is known, in
 * the route's loading state), the count tiles, and the two columns of lists and the heatmap that follow — the
 * default layout, so the real one arrives where its placeholder was.
 */
export function HomeSkeleton({
  capture = true,
  activity,
}: {
  capture?: boolean;
  /** The real activity section, drawn empty — it needs no placeholder. */
  activity?: ReactNode;
}) {
  return (
    <div className="mb-10 flex flex-col gap-8" aria-hidden="true">
      {capture && (
      <div className="wsd-skeleton flex h-[46px] items-center gap-2.5 rounded-[1.375rem] border border-line-subtle bg-fill-soft px-[1.125rem]">
        <span className="h-3.5 w-3 rounded-[3px] bg-line" />
        <span className="h-3 w-28 rounded bg-line" />
      </div>
      )}
      <div className="wsd-skeleton grid grid-cols-2 gap-2 md:auto-rows-[5rem] md:grid-cols-4 md:gap-3">
        <div className={`${TILE} col-span-2 md:row-span-2`}>
          <span className="h-2.5 w-12 rounded bg-line" />
          <span className="h-10 w-20 rounded-md bg-line md:h-12" />
        </div>
        <div className={`${TILE} col-span-2`}>
          <span className="h-2.5 w-24 rounded bg-line" />
          <span className="h-6 w-10 rounded-md bg-line" />
        </div>
        <div className={TILE}>
          <span className="h-2.5 w-20 rounded bg-line" />
          <span className="h-6 w-10 rounded-md bg-line" />
        </div>
        <div className={TILE}>
          <span className="h-2.5 w-14 rounded bg-line" />
          <span className="h-6 w-8 rounded-md bg-line" />
        </div>
      </div>
      <div className="grid grid-cols-1 gap-x-8 gap-y-8 md:grid-cols-2 lg:grid-cols-3">
        <div className="wsd-skeleton min-w-0">
          <SectionHeadingSkeleton />
          <RowsSkeleton count={6} />
        </div>
        {activity ? (
          <div className="min-w-0 md:col-span-2 lg:col-span-2">{activity}</div>
        ) : (
          <div className="wsd-skeleton min-w-0 md:col-span-2 lg:col-span-2">
            <SectionHeadingSkeleton />
            <HeatmapSkeleton />
          </div>
        )}
      </div>
    </div>
  );
}
