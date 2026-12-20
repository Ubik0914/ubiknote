/**
 * Today's note: one path, worked out from a format the workspace chooses to
 * match how it files things.
 *
 * The pieces were already here and not joined up. `template-vars.ts` expands
 * `{{date:YYYY/MM}}` and says in its own comment that it exists because "a
 * vault filed by date (日次/2026/2026-10-13.md) wants the day in the text as
 * much as in the path". The template folder can seed a new note's body. What
 * was missing was the sentence that puts them together: *this* path, today,
 * and open it whether or not it exists yet.
 *
 * Expanded in the browser, never on the server. The clock that decides which
 * day it is has to be the one the person is looking at — a server would use
 * UTC and be a day out for nine hours of every day in Japan, which for a daily
 * note is the whole feature being wrong every evening.
 */

import { expandTemplate } from "./template-vars";

/** Why a configured format cannot be used. */
export type DailyNoteProblem =
  /** No format configured — the feature is off. */
  | "unset"
  /** Expanded to nothing, or to only separators. */
  | "empty"
  /** Absolute, or climbing out of the workspace with `..`. */
  | "escapes"
  /** Not a Markdown file. */
  | "not-markdown";

export type DailyNoteResult =
  | { ok: true; path: string }
  | { ok: false; problem: DailyNoteProblem };

/**
 * Where today's note lives, for a given format.
 *
 * The format is an ordinary template string, so everything `{{date:…}}` can do
 * works here and nothing new had to be invented:
 *
 *   日次/{{date:YYYY}}/{{date:YYYY-MM-DD}}.md
 *   Journal/{{date:YYYY-MM}}/{{date:DD}}.md
 *   {{date}}.md
 */
export function dailyNotePath(format: string, now = new Date()): DailyNoteResult {
  const configured = format.trim();
  if (!configured) return { ok: false, problem: "unset" };

  const expanded = expandTemplate(configured, { now })
    .split("/")
    .map((segment) => segment.trim())
    .filter(Boolean)
    .join("/");
  if (!expanded) return { ok: false, problem: "empty" };

  // A format is written by hand, so it can say things a path may not. Checked
  // after expanding, because the tokens are where a surprise would come from.
  if (format.trimStart().startsWith("/")) return { ok: false, problem: "escapes" };
  if (expanded.split("/").some((segment) => segment === "..")) {
    return { ok: false, problem: "escapes" };
  }
  if (!expanded.toLowerCase().endsWith(".md")) {
    return { ok: false, problem: "not-markdown" };
  }
  return { ok: true, path: expanded };
}

/**
 * What opening today's note should do, given the paths the workspace holds.
 *
 * Two outcomes rather than one: a note that is already there is opened as it
 * is, and one that is not becomes a draft seeded from the template — which is
 * not written until it is saved, like every other new note here. Nothing is
 * created merely by looking.
 */
export function dailyNoteAction(input: {
  format: string;
  /** Every path in the workspace, to tell "open" from "start". */
  paths: readonly string[];
  /** Template to seed a new one from, or "" for a blank note. */
  template?: string;
  now?: Date;
}): { kind: "open"; path: string } | { kind: "create"; path: string; template: string } | {
  kind: "unavailable";
  problem: DailyNoteProblem;
} {
  const resolved = dailyNotePath(input.format, input.now);
  if (!resolved.ok) return { kind: "unavailable", problem: resolved.problem };
  if (input.paths.includes(resolved.path)) return { kind: "open", path: resolved.path };
  return { kind: "create", path: resolved.path, template: input.template?.trim() ?? "" };
}
