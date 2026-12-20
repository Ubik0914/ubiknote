// What the workspace home remembers on this device: which notes were opened
// and when, which are pinned, how the home is laid out, and — for the
// browser-only workspace, which has no commit history — which notes were
// written on which day.
//
// All of it is per device (localStorage), like the palette's "recently
// opened" order (lib/workspace/recent-notes.ts): it is the record of one
// person's attention on one screen, not a property of the notes, so nothing
// here is written into the workspace and nothing asks for metadata by hand.
// Paths that no longer exist are not cleaned up here; readers filter against
// the current note list, so a renamed or deleted note simply drops out.

import { storageKey } from "@/lib/branding";
import { emit } from "@/lib/workspace/events";

const VIEWS_MAX = 500;
const PINS_MAX = 50;
const ACTIVITY_DAYS_MAX = 400;
const ACTIVITY_PATHS_PER_DAY = 200;

function workspaceId(owner: string, repo: string): string {
  return `${owner}/${repo}`;
}

function read<T>(key: string, fallback: T, valid: (v: unknown) => v is T): T {
  if (typeof window === "undefined") return fallback;
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    const parsed: unknown = JSON.parse(raw);
    return valid(parsed) ? parsed : fallback;
  } catch {
    return fallback;
  }
}

function write(key: string, value: unknown): void {
  if (typeof window === "undefined") return;
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // A full or unavailable storage costs this record, nothing more.
  }
  emit("home-changed");
}

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);
const isStringArray = (v: unknown): v is string[] =>
  Array.isArray(v) && v.every((x) => typeof x === "string");

// ─── Views ──────────────────────────────────────────────────────────────────

const viewsKey = (owner: string, repo: string) =>
  storageKey(`homeViews:${workspaceId(owner, repo)}`);

/** When each note was last opened on this device, in ms since the epoch. */
export function readViews(owner: string, repo: string): Record<string, number> {
  const raw = read(viewsKey(owner, repo), {} as Record<string, unknown>, isRecord);
  const out: Record<string, number> = {};
  for (const [path, at] of Object.entries(raw)) {
    if (typeof at === "number" && Number.isFinite(at)) out[path] = at;
  }
  return out;
}

/** Records that `path` was opened now. Keeps the newest VIEWS_MAX entries. */
export function recordView(owner: string, repo: string, path: string, now = Date.now()): void {
  const views = readViews(owner, repo);
  views[path] = now;
  const kept = Object.entries(views)
    .sort((a, b) => b[1] - a[1])
    .slice(0, VIEWS_MAX);
  write(viewsKey(owner, repo), Object.fromEntries(kept));
}

// ─── Pins ───────────────────────────────────────────────────────────────────

const pinsKey = (owner: string, repo: string) =>
  storageKey(`homePins:${workspaceId(owner, repo)}`);

/** Pinned note paths, in the order they were pinned. */
export function readPins(owner: string, repo: string): string[] {
  return read(pinsKey(owner, repo), [] as string[], isStringArray);
}

export function isPinned(owner: string, repo: string, path: string): boolean {
  return readPins(owner, repo).includes(path);
}

/** Pins `path` if it is not pinned, unpins it if it is. Returns the new state. */
export function togglePin(owner: string, repo: string, path: string): boolean {
  const pins = readPins(owner, repo);
  const pinned = pins.includes(path);
  const next = pinned ? pins.filter((p) => p !== path) : [...pins, path].slice(-PINS_MAX);
  write(pinsKey(owner, repo), next);
  return !pinned;
}

// ─── Layout ─────────────────────────────────────────────────────────────────

const LAYOUT_KEY = storageKey("homeLayout");

/** The home's sections, in the order shown, and which are hidden. */
export type HomeLayout = { order: string[]; hidden: string[] };

const isLayout = (v: unknown): v is HomeLayout =>
  isRecord(v) && isStringArray(v.order) && isStringArray(v.hidden);

/**
 * The saved layout, reconciled with the sections that exist: unknown ids are
 * dropped, and a section added since the layout was saved takes its default
 * place rather than vanishing.
 */
export function readLayout(defaults: readonly string[]): HomeLayout {
  const saved = read<HomeLayout | null>(LAYOUT_KEY, null, (v): v is HomeLayout | null => isLayout(v));
  if (!saved) return { order: [...defaults], hidden: [] };
  const known = new Set(defaults);
  const order = saved.order.filter((id) => known.has(id));
  defaults.forEach((id, i) => {
    if (order.includes(id)) return;
    // After the section that precedes it by default, or first.
    const before = defaults.slice(0, i).reverse().find((d) => order.includes(d));
    order.splice(before ? order.indexOf(before) + 1 : 0, 0, id);
  });
  return { order, hidden: saved.hidden.filter((id) => known.has(id)) };
}

export function writeLayout(layout: HomeLayout): void {
  write(LAYOUT_KEY, layout);
}

export function resetLayout(): void {
  if (typeof window === "undefined") return;
  try {
    localStorage.removeItem(LAYOUT_KEY);
  } catch {
    // As above.
  }
  emit("home-changed");
}

// ─── Activity in the browser-only workspace ────────────────────────────────

const ACTIVITY_KEY = storageKey("homeActivity:local");

/** Per local day: the notes written to, and how many were created. */
type ActivityDay = { u: string[]; c: number };
type ActivityLog = Record<string, ActivityDay>;

const isLog = (v: unknown): v is ActivityLog =>
  isRecord(v) &&
  Object.values(v).every(
    (d) => isRecord(d) && isStringArray(d.u) && typeof d.c === "number",
  );

/** `YYYY-MM-DD` of `at` in local time. */
export function dayKey(at: Date | number): string {
  const d = typeof at === "number" ? new Date(at) : at;
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

/**
 * Records a write in the browser-only workspace. A note counts once per day
 * however often it autosaves, so a day's number is "notes written", not
 * "keystrokes saved".
 */
export function recordLocalWrite(path: string, created: boolean, now = new Date()): void {
  const log = read<ActivityLog>(ACTIVITY_KEY, {}, isLog);
  const key = dayKey(now);
  const day = log[key] ?? { u: [], c: 0 };
  const firstToday = !day.u.includes(path);
  if (!firstToday && !created) return;
  if (firstToday && day.u.length < ACTIVITY_PATHS_PER_DAY) day.u.push(path);
  if (created) day.c += 1;
  log[key] = day;
  const kept = Object.keys(log).sort().slice(-ACTIVITY_DAYS_MAX);
  write(ACTIVITY_KEY, Object.fromEntries(kept.map((k) => [k, log[k]])));
}

/** The local log as day → notes written, and day → notes created. */
export function readLocalActivity(): {
  written: Record<string, number>;
  created: Record<string, number>;
} {
  const log = read<ActivityLog>(ACTIVITY_KEY, {}, isLog);
  const written: Record<string, number> = {};
  const created: Record<string, number> = {};
  for (const [day, entry] of Object.entries(log)) {
    written[day] = entry.u.length;
    if (entry.c > 0) created[day] = entry.c;
  }
  return { written, created };
}
