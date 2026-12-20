"use client";

// A year of writes as a contribution graph: one square per day, a column per
// week, darker for busier days. The exact figure is on each square's title,
// for the pointer and for a screen reader; the year's total is beside the
// section's name.

import { useLayoutEffect, useMemo, useRef } from "react";

import { useLocale, useT } from "@/components/i18n";
import { activityGrid } from "@/lib/workspace/home-data";

const LEVEL_CLASS = [
  "bg-fill-strong",
  "bg-blue-200 dark:bg-blue-900",
  "bg-blue-400 dark:bg-blue-700",
  "bg-blue-500 dark:bg-blue-500",
  "bg-blue-700 dark:bg-blue-300",
] as const;

export function ActivityHeatmap({ days, today }: { days: Record<string, number>; today: Date }) {
  const t = useT();
  const locale = useLocale();
  // 52 weeks: a year, and narrow enough for the two columns it has on a laptop.
  const grid = useMemo(() => activityGrid(days, today, 52), [days, today]);
  const scrollRef = useRef<HTMLDivElement>(null);

  // On a narrow screen the graph scrolls; the end of it is the part to see.
  useLayoutEffect(() => {
    const el = scrollRef.current;
    if (el) el.scrollLeft = el.scrollWidth;
  }, [grid]);

  const monthFormat = useMemo(() => new Intl.DateTimeFormat(locale, { month: "short" }), [locale]);
  const months = grid.columns.map((column, i) => {
    const first = column[0];
    // The first column is part of a month, and its name would be cut off at
    // the graph's edge; months are named where they begin.
    if (!first || i === 0) return null;
    const month = first.day.slice(5, 7);
    const previous = i > 0 ? grid.columns[i - 1][0]?.day.slice(5, 7) : null;
    if (month === previous) return null;
    const [y, m] = first.day.split("-").map(Number);
    return monthFormat.format(new Date(y, m - 1, 1));
  });

  return (
    <div ref={scrollRef} className="overflow-x-auto px-2 pb-1 [scrollbar-width:thin]">
      <div className="inline-flex flex-col gap-1">
        <div className="flex gap-[3px] text-[10px] leading-none text-ink-faint" aria-hidden="true">
          {months.map((label, i) => (
            <span key={i} className="w-[10px] overflow-visible whitespace-nowrap">
              {label ?? ""}
            </span>
          ))}
        </div>
        <div className="flex gap-[3px]" role="img" aria-label={t("home.activity.total", { count: grid.total })}>
          {grid.columns.map((column, i) => (
            <div key={i} className="flex flex-col gap-[3px]">
              {column.map((cell, j) =>
                cell ? (
                  <span
                    key={j}
                    title={t("home.activity.cell", { day: cell.day, count: cell.count })}
                    className={`h-[10px] w-[10px] rounded-[2px] transition-colors duration-500 ${LEVEL_CLASS[cell.level]}`}
                  />
                ) : (
                  <span key={j} className="h-[10px] w-[10px]" />
                ),
              )}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
