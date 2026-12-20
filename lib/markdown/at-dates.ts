// Dates in the editor's `@` menu (#872).
//
// `@` already suggests notes. It now also suggests days — today, tomorrow,
// yesterday, the day after tomorrow, or a date typed out — and inserts a link
// to that day's note, so a date in a note leads to what was written that day.
// Where the workspace has a daily-note format (Settings → Beta), the link
// goes to that path; without one it is `[[YYYY-MM-DD]]`, as Obsidian writes a
// date.
//
// A time after the date (`@明日 9:00`) adds a reminder: ` ⏰09:00` after the
// link, which lib/workspace/reminders.ts reads back and announces.

import { dailyNotePath } from "@/lib/workspace/daily-note";

export type DateOption = {
  /** What the menu shows: 今日, 明日, 2026-12-20 … */
  label: string;
  /** The date (and time) it stands for, shown beside the label. */
  detail: string;
  /** The text the option inserts in place of `@query`. */
  insert: string;
  /** Set when the option carries a reminder. */
  reminder?: { date: string; time: string };
};

const WORDS: { offset: number; names: string[]; label: string }[] = [
  { offset: 0, names: ["today", "今日", "きょう"], label: "今日" },
  { offset: 1, names: ["tomorrow", "明日", "あした", "あす"], label: "明日" },
  { offset: -1, names: ["yesterday", "昨日", "きのう"], label: "昨日" },
  { offset: 2, names: ["明後日", "あさって"], label: "明後日" },
];

function pad(n: number): string {
  return String(n).padStart(2, "0");
}

/** `YYYY-MM-DD` of a local date. */
export function isoDay(d: Date): string {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

function addDays(d: Date, n: number): Date {
  const out = new Date(d.getFullYear(), d.getMonth(), d.getDate());
  out.setDate(out.getDate() + n);
  return out;
}

/** A typed date: `2026-12-20`, `2026/12/20`, `12/20`, `12-20`. Null if not one. */
export function parseTypedDate(text: string, now: Date): Date | null {
  const full = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/.exec(text);
  const short = /^(\d{1,2})[-/](\d{1,2})$/.exec(text);
  let y: number, m: number, d: number;
  if (full) [y, m, d] = [Number(full[1]), Number(full[2]), Number(full[3])];
  else if (short) [y, m, d] = [now.getFullYear(), Number(short[1]), Number(short[2])];
  else return null;
  const date = new Date(y, m - 1, d);
  if (date.getFullYear() !== y || date.getMonth() !== m - 1 || date.getDate() !== d) return null;
  return date;
}

/** `9:00`, `09:30`, `18:5` → `HH:MM`; null if not a time of day. */
export function parseTime(text: string): string | null {
  const m = /^(\d{1,2}):(\d{2})$/.exec(text);
  if (!m) return null;
  const h = Number(m[1]);
  const min = Number(m[2]);
  if (h > 23 || min > 59) return null;
  return `${pad(h)}:${pad(min)}`;
}

/** The link a day is written as: its daily note where there is a format. */
export function dayLink(day: Date, dailyFormat: string): string {
  const iso = isoDay(day);
  const daily = dailyNotePath(dailyFormat, day);
  if (!daily.ok) return `[[${iso}]]`;
  const target = daily.path.replace(/\.md$/i, "");
  return target === iso ? `[[${iso}]]` : `[[${target}|${iso}]]`;
}

/**
 * The days `@query` could mean. `query` is what follows the `@`, possibly with
 * a time after a space. Empty for a query that names no day, so the note
 * suggestions are all that is shown.
 */
export function dateOptions(query: string, now: Date, dailyFormat: string): DateOption[] {
  const [head = "", timeText, ...rest] = query.trim().split(/\s+/);
  if (rest.length > 0) return [];
  const time = timeText === undefined ? null : parseTime(timeText);
  if (timeText !== undefined && time === null) return [];
  const q = head.toLowerCase();

  const days: { label: string; day: Date }[] = [];
  const typed = q ? parseTypedDate(q, now) : null;
  if (typed) days.push({ label: isoDay(typed), day: typed });
  for (const w of WORDS) {
    if (q && !w.names.some((n) => n.startsWith(q))) continue;
    // A bare `@` offers today, tomorrow and yesterday; the rest need a word.
    if (!q && w.offset === 2) continue;
    days.push({ label: w.label, day: addDays(now, w.offset) });
  }

  return days.map(({ label, day }) => {
    const iso = isoDay(day);
    const link = dayLink(day, dailyFormat);
    if (!time) return { label, detail: iso, insert: link };
    return {
      label: `${label} ${time}`,
      detail: `${iso} ${time} にリマインド`,
      insert: `${link} ⏰${time}`,
      reminder: { date: iso, time },
    };
  });
}
