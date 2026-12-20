// Naming a note nobody titled.
//
// A note gets its name from the inline title. Leave that blank and the name has
// to come from somewhere — either the body's first line, or the clock. Which
// one is a preference (Settings → Files), because the two suit different
// habits: writing a note that starts with its own subject, versus capturing
// something now and deciding what it was later.

import { deriveNoteName } from "@/lib/workspace/path";

/** Where an untitled note's name comes from. */
export const VALID_UNTITLED_NAMES = ["first-line", "date"] as const;
export type UntitledNameSource = (typeof VALID_UNTITLED_NAMES)[number];

/**
 * A sortable local timestamp, e.g. `2026-06-29-153045`. The time is in there
 * on purpose: a date alone would name every untitled note made today the same
 * thing, and saving the second one would overwrite the first.
 *
 * Also the Inbox's filename format — quick capture has always named notes this
 * way, and this is that function, now shared rather than copied.
 */
export function timestampName(now: Date = new Date()): string {
  const p = (n: number) => String(n).padStart(2, "0");
  return (
    `${now.getFullYear()}-${p(now.getMonth() + 1)}-${p(now.getDate())}` +
    `-${p(now.getHours())}${p(now.getMinutes())}${p(now.getSeconds())}`
  );
}

/**
 * The name an untitled note takes, or `""` when there is nothing to go on —
 * which only happens under `first-line` with an empty body, and leaves the
 * caller to ask. `date` always answers.
 */
export function untitledNoteName(
  source: UntitledNameSource,
  body: string,
  now: Date = new Date(),
): string {
  return source === "date" ? timestampName(now) : deriveNoteName(body);
}
