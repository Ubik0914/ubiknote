// Real-time co-editing of one note (#869): the part both ends agree on.
//
// Two people with write access open the same note. Until this they could see
// each other (presence, lib/workspace/presence.ts) and their saves were
// guarded, but the second save to land still met the first as a conflict.
// Now their editors share one document, merged character by character with a
// CRDT (Yjs), and each sees where the other's cursor is.
//
// There is no socket. The app runs on serverless functions, so the merge is
// relayed over short HTTP polls through the same store presence uses (Upstash
// Redis when configured, this instance's memory otherwise):
//
//   - A tab joins a note's room. If the room is empty it seeds it with the
//     note as loaded; otherwise it takes the room's document, which holds
//     everyone's edits so far, and drops its own copy — two seeds of the same
//     text would be the text twice.
//   - From then on each poll sends the tab's own changes since the last one
//     (a Yjs update) and its cursor (an awareness update), and gets back
//     everyone else's. Yjs updates commute and repeat harmlessly, so order and
//     duplicates do not matter; nothing typed by anybody is dropped.
//   - Git is still where the note lives. While several people are in a room,
//     one of them — the leader, the editing tab with the lowest client id —
//     commits on the usual autosave; the others leave it to them and adopt
//     each commit as their own base, so the saves stop racing.
//
// This file is pure: the request shape, the limits, who leads. The store is
// lib/workspace/collab-store.ts, the route app/api/workspace/collab/route.ts,
// the client components/use-collab.ts.

/** Poll this often while somebody else is in the room. */
export const POLL_ACTIVE_MS = 700;
/** And this often while the tab is alone in it: only to be found. */
export const POLL_IDLE_MS = 3_000;
/** A tab not heard from for this long has left. */
export const PEER_STALE_MS = 12_000;
/** A room is forgotten this long after its last request. */
export const ROOM_TTL_MS = 15 * 60_000;
/** Recent updates kept for incremental polls; older ones are merged away. */
export const LOG_KEEP = 64;
/** Merge the log into the room's state once it is this long. */
export const LOG_COMPACT_AT = 200;

/** One update or awareness blob, base64. Big enough for a pasted chapter. */
export const MAX_UPDATE_BYTES = 2 * 1024 * 1024;
/** A cursor is a few dozen bytes; anything much bigger is not one. */
export const MAX_AWARENESS_BYTES = 4 * 1024;
/** The committed text other tabs take as their base, when it is this small. */
export const MAX_COMMITTED_TEXT = 512 * 1024;

const CLIENT_RE = /^[A-Za-z0-9_-]{8,64}$/;
const SHA_RE = /^[0-9a-f]{40}$|^[0-9a-f]{64}$/;
const B64_RE = /^[A-Za-z0-9+/]*={0,2}$/;
const MAX_PATH = 1024;

/** What a tab sends on each poll. */
export type CollabRequest = {
  client: string;
  path: string;
  /** Blob SHA the tab's note was loaded at; null for a note not yet written. */
  sha: string | null;
  /** The last room sequence number this tab has; -1 to join. */
  since: number;
  /** The tab's own changes since its last poll (Yjs update). */
  update?: string;
  /** The tab's whole document, to start an empty room with. */
  seed?: string;
  /** The tab's cursor and name (y-protocols awareness update). */
  awareness?: string;
  /** The tab just committed the room's document. */
  committed?: CommittedInfo;
  leave?: boolean;
};

/** A commit one of the room's tabs made: the others take it as their base. */
export type CommittedInfo = {
  sha: string;
  commitSha?: string;
  /** The committed text, so the others can measure "unsaved" against it. */
  body?: string;
};

/** What the server answers. */
export type CollabResponse = {
  /** The room's sequence number after this request. */
  seq: number;
  /** The room has no document: send `seed`. */
  empty?: boolean;
  /** The whole document, for a tab joining or too far behind for the log. */
  state?: string;
  /** Other tabs' updates since `since`. */
  updates?: string[];
  /** Other tabs' cursors. */
  awareness?: string[];
  /** The last commit made from the room. */
  committed?: CommittedInfo;
};

function isB64(value: unknown, max: number): value is string {
  return typeof value === "string" && value.length <= Math.ceil((max * 4) / 3) + 4 && B64_RE.test(value);
}

/** Reads a request out of an untrusted body, or null when any part is off. */
export function parseCollabRequest(body: unknown): CollabRequest | null {
  if (!body || typeof body !== "object") return null;
  const b = body as Record<string, unknown>;
  if (typeof b.client !== "string" || !CLIENT_RE.test(b.client)) return null;
  if (typeof b.path !== "string" || b.path === "" || b.path.length > MAX_PATH) return null;
  if (b.path.includes("\0") || b.path.split("/").some((s) => s === ".." || s === ".")) return null;
  if (b.sha !== null && (typeof b.sha !== "string" || !SHA_RE.test(b.sha))) return null;
  if (typeof b.since !== "number" || !Number.isInteger(b.since) || b.since < -1) return null;
  const out: CollabRequest = { client: b.client, path: b.path, sha: b.sha, since: b.since };
  if (b.update !== undefined) {
    if (!isB64(b.update, MAX_UPDATE_BYTES)) return null;
    if (b.update) out.update = b.update;
  }
  if (b.seed !== undefined) {
    if (!isB64(b.seed, MAX_UPDATE_BYTES) || !b.seed) return null;
    out.seed = b.seed;
  }
  if (b.awareness !== undefined) {
    if (!isB64(b.awareness, MAX_AWARENESS_BYTES)) return null;
    if (b.awareness) out.awareness = b.awareness;
  }
  if (b.committed !== undefined) {
    const c = b.committed as Record<string, unknown> | null;
    if (!c || typeof c !== "object" || typeof c.sha !== "string" || !SHA_RE.test(c.sha)) return null;
    if (c.commitSha !== undefined && (typeof c.commitSha !== "string" || !SHA_RE.test(c.commitSha))) return null;
    if (c.body !== undefined && (typeof c.body !== "string" || c.body.length > MAX_COMMITTED_TEXT)) return null;
    out.committed = {
      sha: c.sha,
      ...(c.commitSha ? { commitSha: c.commitSha as string } : {}),
      ...(typeof c.body === "string" ? { body: c.body } : {}),
    };
  }
  if (b.leave === true) out.leave = true;
  return out;
}

/** What a tab says about itself in its awareness state. */
export type CollabPeer = {
  /** Yjs client id of the tab's document. */
  id: number;
  login: string;
  editing: boolean;
};

/**
 * Who commits while several tabs share the room: the editing tab with the
 * lowest Yjs client id. Every tab works it out from the same awareness
 * states, so they agree without asking each other. Null when nobody in the
 * room is editing.
 */
export function leaderOf(peers: readonly CollabPeer[]): number | null {
  let best: number | null = null;
  for (const p of peers) {
    if (!p.editing) continue;
    if (best === null || p.id < best) best = p.id;
  }
  return best;
}

/** A colour for a login's cursor, the same on every screen. */
export function colorFor(login: string): { color: string; light: string } {
  let h = 0;
  for (let i = 0; i < login.length; i++) h = (h * 31 + login.charCodeAt(i)) >>> 0;
  const hue = h % 360;
  return { color: `hsl(${hue} 70% 45%)`, light: `hsl(${hue} 70% 45% / 0.22)` };
}
