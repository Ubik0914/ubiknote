// Who else has a note open, and what that means for the copy on this screen.
//
// A GitHub workspace can be written by more than one person: everyone with
// write access to the repository. Until this, nobody could see anybody else.
// Two people editing the same note found out about each other only when the
// second save collided with the first and the conflict prompt came up — the
// last line of defence, reached first.
//
// So every open note reports, every few seconds, "this GitHub account has this
// note open, reading or editing, based on this version". The server keeps the
// reports for a short while (app/api/workspace/presence/route.ts) and hands
// each client everyone else's. This file is the part both ends agree on: the
// shape of a report, which reports still count, and what a client should do
// about the ones it gets back. It is pure, so it is tested on its own.
//
// What the reports are for, in order of how much they prevent:
//  1. Knowing. The note shows the other people's GitHub avatars, and who is
//     editing rather than reading. Two people who can see each other do not
//     need a merge.
//  2. Warning before the race starts. Switching to edit while somebody else
//     is already editing says so first.
//  3. Catching up at once. A report carries the version its sender's buffer
//     is based on. When somebody else is on a version this client is not,
//     the client asks the remote straight away instead of waiting for the
//     60-second freshness poll (components/use-note-freshness.ts). What it
//     does with the answer is the existing path: a clean buffer comes
//     forward silently, an edited one is offered the choice
//     (lib/workspace/note-base.ts).
//  4. The SHA-guarded save stays exactly as it was, underneath all of this.
//     Presence is advisory: a lost report can make the picture stale, never
//     a save wrong.

import { GITHUB_WEB_URL } from "@/lib/github/hosts";

/** How a client has the note open. */
export type PresenceState = "viewing" | "editing";

/** One client's report: one browser tab with one note open. */
export type PresenceEntry = {
  /** GitHub login. Taken from the session on the server, never the body. */
  login: string;
  /** Random per tab, so two tabs of one person are two entries. */
  client: string;
  /** The open note's path in the repository. */
  path: string;
  state: PresenceState;
  /** Blob SHA the tab's buffer is based on. Null for a draft. */
  sha: string | null;
  /** Server time the report arrived, epoch ms. */
  at: number;
};

/** What a client sends. The server adds `login` and `at`. */
export type PresenceReport = {
  client: string;
  path: string;
  state: PresenceState;
  sha: string | null;
};

/** Reports are sent this often while the tab is in front. */
export const HEARTBEAT_MS = 15_000;

/**
 * A report older than this is somebody who left without saying so — a closed
 * laptop, a dropped connection. Three missed heartbeats, so one slow request
 * does not make a person flicker out and back.
 */
export const STALE_AFTER_MS = HEARTBEAT_MS * 3;

const CLIENT_RE = /^[A-Za-z0-9_-]{8,64}$/;
const SHA_RE = /^[0-9a-f]{40}$|^[0-9a-f]{64}$/;
const MAX_PATH = 1024;

/**
 * Reads a report out of an untrusted request body, or null when any part of it
 * is not what a client of this app sends. Nothing here is trusted for access —
 * that is the route's repository check — but a store keyed and filled by
 * request bodies has to refuse what would bloat or confuse it.
 */
export function parseReport(body: unknown): PresenceReport | null {
  if (typeof body !== "object" || body === null) return null;
  const b = body as Record<string, unknown>;
  const { client, path, state, sha } = b;
  if (typeof client !== "string" || !CLIENT_RE.test(client)) return null;
  if (typeof path !== "string" || !path || path.length > MAX_PATH) return null;
  if (path.startsWith("/") || path.split("/").includes("..")) return null;
  if (state !== "viewing" && state !== "editing") return null;
  if (sha !== null && (typeof sha !== "string" || !SHA_RE.test(sha))) return null;
  return { client, path, state, sha };
}

/** The store's field for one tab. Login first, so one person's tabs sort together. */
export function entryField(login: string, client: string): string {
  return `${login.toLowerCase()}:${client}`;
}

/** Entries that still count at `now`. Anything unparseable is dropped too. */
export function freshEntries(entries: readonly PresenceEntry[], now: number): PresenceEntry[] {
  return entries.filter((e) => now - e.at < STALE_AFTER_MS && e.at <= now + STALE_AFTER_MS);
}

/** Parses one stored value; null for anything that is not an entry. */
export function decodeEntry(raw: unknown): PresenceEntry | null {
  let value: unknown = raw;
  if (typeof raw === "string") {
    try {
      value = JSON.parse(raw);
    } catch {
      return null;
    }
  }
  if (typeof value !== "object" || value === null) return null;
  const v = value as Record<string, unknown>;
  const report = parseReport(v);
  if (!report) return null;
  if (typeof v.login !== "string" || !v.login) return null;
  if (typeof v.at !== "number" || !Number.isFinite(v.at)) return null;
  return { ...report, login: v.login, at: v.at };
}

/** One person on one note, however many tabs they have it open in. */
export type Collaborator = {
  login: string;
  /** Editing in any of their tabs. */
  editing: boolean;
  /** Every version their tabs are based on. */
  shas: string[];
  /** Their newest report, epoch ms. */
  at: number;
};

/**
 * The other people on `path`, as the note should show them: one per login —
 * a person with two tabs is still one person — editors first, then by name so
 * the row does not reshuffle on every heartbeat.
 *
 * "Other" means another login, not another tab. The same person in a second
 * tab is not somebody to be warned about; their saves are still caught,
 * because {@link needsRecheck} looks at tabs, not people.
 */
export function collaboratorsOn(
  entries: readonly PresenceEntry[],
  path: string,
  me: { login: string },
): Collaborator[] {
  const mine = me.login.toLowerCase();
  const byLogin = new Map<string, Collaborator>();
  for (const e of entries) {
    if (e.path !== path) continue;
    if (e.login.toLowerCase() === mine) continue;
    const key = e.login.toLowerCase();
    const prev = byLogin.get(key);
    if (!prev) {
      byLogin.set(key, {
        login: e.login,
        editing: e.state === "editing",
        shas: e.sha ? [e.sha] : [],
        at: e.at,
      });
      continue;
    }
    prev.editing ||= e.state === "editing";
    if (e.sha && !prev.shas.includes(e.sha)) prev.shas.push(e.sha);
    prev.at = Math.max(prev.at, e.at);
  }
  return [...byLogin.values()].sort(
    (a, b) =>
      Number(b.editing) - Number(a.editing) ||
      a.login.toLowerCase().localeCompare(b.login.toLowerCase()),
  );
}

/**
 * Versions other tabs on `path` hold that this tab does not, and that it has
 * not already asked the remote about.
 *
 * Another tab on a different version means one of the two is behind. Which one
 * is not knowable from here — the other tab may be the stale one — so this
 * does not decide; it says "ask", and the answer comes from GitHub through the
 * same check the freshness poll makes. `asked` is the set of versions already
 * asked about for this note, so a colleague who is simply behind costs one
 * check, not one per heartbeat.
 *
 * This tab's own other tabs count here (unlike {@link collaboratorsOn}): a save
 * from a second window is exactly as much news as a save from a colleague.
 */
export function needsRecheck(
  entries: readonly PresenceEntry[],
  path: string,
  me: { client: string; sha: string | null },
  asked: ReadonlySet<string>,
): string[] {
  if (!me.sha) return [];
  const out = new Set<string>();
  for (const e of entries) {
    if (e.path !== path || e.client === me.client || !e.sha) continue;
    if (e.sha === me.sha || asked.has(e.sha)) continue;
    out.add(e.sha);
  }
  return [...out];
}

/** The people already editing `path` — who to name before this tab joins them. */
export function editorsOn(
  entries: readonly PresenceEntry[],
  path: string,
  me: { login: string },
): string[] {
  return collaboratorsOn(entries, path, me)
    .filter((c) => c.editing)
    .map((c) => c.login);
}

/**
 * A GitHub account's avatar, at `size` CSS pixels (doubled for sharp screens).
 * `<host>/<login>.png` rather than the avatar CDN's own host, because it is
 * the address GitHub Enterprise serves too (lib/github/hosts.ts).
 */
export function avatarUrl(login: string, size = 24): string {
  return `${profileUrl(login)}.png?size=${size * 2}`;
}

/** A GitHub account's profile page. */
export function profileUrl(login: string): string {
  return `${GITHUB_WEB_URL}/${encodeURIComponent(login)}`;
}
