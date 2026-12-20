// Reminders written into notes (#872): a day link followed by `⏰HH:MM`,
//
//   会議の資料を送る [[日次/2026/2026-12-20|2026-12-20]] ⏰09:00
//   [[2026-12-20]] ⏰18:30
//
// as the editor's `@` menu writes them (lib/markdown/at-dates.ts). This finds
// them in a note's text and works out when each is due. The reminder lives in
// the note, so it travels with the workspace like everything else in it; what
// stays on the device is only which ones it has already announced.

export type Reminder = {
  /** The note the reminder is written in. */
  path: string;
  /** 1-based line it is on. */
  line: number;
  /** The line's text without the link and the time: what to be reminded of. */
  text: string;
  /** When it is due, local time. */
  at: Date;
  /** Stable key for "already announced": note, date, time and text. */
  key: string;
};

// `[[target]]` or `[[target|label]]`, where the label (or else the target's
// last segment) is a date; then `⏰HH:MM`.
const REMINDER_RE =
  /\[\[([^\]|\n]+?)(?:\|([^\]\n]+))?\]\]\s*⏰\s*(\d{1,2}):(\d{2})/g;
const ISO_DAY = /(\d{4})-(\d{2})-(\d{2})$/;

function dayOf(target: string, label: string | undefined): [number, number, number] | null {
  const m = ISO_DAY.exec((label ?? target).trim()) ?? ISO_DAY.exec(target.trim());
  if (!m) return null;
  return [Number(m[1]), Number(m[2]), Number(m[3])];
}

/** Every reminder in a note. Lines inside code fences are skipped. */
export function remindersIn(path: string, content: string): Reminder[] {
  const out: Reminder[] = [];
  let inFence = false;
  const lines = content.split("\n");
  lines.forEach((lineText, i) => {
    if (/^\s{0,3}(`{3,}|~{3,})/.test(lineText)) {
      inFence = !inFence;
      return;
    }
    if (inFence || !lineText.includes("⏰")) return;
    for (const m of lineText.matchAll(REMINDER_RE)) {
      const day = dayOf(m[1], m[2]);
      const h = Number(m[3]);
      const min = Number(m[4]);
      if (!day || h > 23 || min > 59) continue;
      const at = new Date(day[0], day[1] - 1, day[2], h, min);
      if (at.getMonth() !== day[1] - 1) continue;
      const text =
        lineText
          .replace(REMINDER_RE, "")
          .replace(/^\s*(?:[-*+]\s+(?:\[[ xX]\]\s+)?|\d+[.)]\s+|#{1,6}\s+)/, "")
          .trim() || path.replace(/\.md$/i, "").split("/").pop()!;
      out.push({
        path,
        line: i + 1,
        text,
        at,
        key: `${path}\u0000${at.toISOString()}\u0000${text}`,
      });
    }
  });
  return out;
}

/**
 * The reminders due between `from` (exclusive) and `to` (inclusive), soonest
 * first — the window a scheduler looks ahead into.
 */
export function remindersDue(
  notes: readonly { path: string; content: string }[],
  from: Date,
  to: Date,
): Reminder[] {
  return notes
    .flatMap((n) => remindersIn(n.path, n.content))
    .filter((r) => r.at > from && r.at <= to)
    .sort((a, b) => a.at.getTime() - b.at.getTime());
}
