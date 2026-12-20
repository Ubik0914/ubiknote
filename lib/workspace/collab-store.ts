import "server-only";

import { mergeUpdates } from "yjs";

import {
  LOG_COMPACT_AT,
  LOG_KEEP,
  PEER_STALE_MS,
  ROOM_TTL_MS,
  type CollabRequest,
  type CollabResponse,
  type CommittedInfo,
} from "@/lib/workspace/collab";

// Where a note's shared document lives between polls (lib/workspace/collab.ts).
//
// The same two tiers as presence (lib/workspace/presence-store.ts): Upstash
// Redis when UPSTASH_REDIS_REST_URL / _TOKEN are set, so every serverless
// instance sees one room; otherwise this instance's memory, which is right for
// one instance and for development, and says nothing to a tab routed
// elsewhere. Unlike presence, a room that cannot be reached is not silently
// replaced by memory mid-session: two tabs merging through two different
// rooms would each think the other gone. An unreachable store is an error,
// and the client falls back to the ordinary guarded save.
//
// One room per note, three keys:
//   collab:<owner>/<repo>:<path>:meta  hash   state (merged update, base64),
//                                             trimmed (updates merged away),
//                                             sha, touched, committed, seeder
//   collab:<owner>/<repo>:<path>:log   list   recent updates {c, u}, oldest first
//   collab:<owner>/<repo>:<path>:aw    hash   client → {u, at} (cursor)
// A log entry's sequence number is its place in the whole history,
// `trimmed + index + 1`, so the list itself is all the ordering there is.
//
// Every request is one transaction that writes first and reads after, so what
// comes back already contains what was sent.

type Cmd = (string | number)[];

function upstashConfig(): { url: string; token: string } | null {
  const url = process.env.UPSTASH_REDIS_REST_URL;
  const token = process.env.UPSTASH_REDIS_REST_TOKEN;
  if (!url || !token) return null;
  return { url: url.replace(/\/$/, ""), token };
}

async function upstashTx(cfg: { url: string; token: string }, commands: Cmd[]): Promise<unknown[]> {
  const res = await fetch(`${cfg.url}/multi-exec`, {
    method: "POST",
    headers: { Authorization: `Bearer ${cfg.token}`, "Content-Type": "application/json" },
    body: JSON.stringify(commands),
    cache: "no-store",
  });
  if (!res.ok) throw new Error(`Upstash ${res.status}`);
  const parsed = (await res.json()) as Array<{ result?: unknown; error?: string }>;
  if (!Array.isArray(parsed)) throw new Error("Upstash malformed response");
  return parsed.map((r) => {
    if (r.error) throw new Error(r.error);
    return r.result;
  });
}

// ── The in-memory store: the few commands used here, with expiry ──────────

type MemValue = { kind: "hash"; v: Map<string, string> } | { kind: "list"; v: string[] } | { kind: "str"; v: string };
const memory = new Map<string, { value: MemValue; expires: number | null }>();

function memGet(key: string, now: number) {
  const e = memory.get(key);
  if (e && e.expires !== null && e.expires <= now) {
    memory.delete(key);
    return undefined;
  }
  return e;
}
function memHash(key: string, now: number, create: boolean): Map<string, string> | null {
  const e = memGet(key, now);
  if (e?.value.kind === "hash") return e.value.v;
  if (!create) return null;
  const v = new Map<string, string>();
  memory.set(key, { value: { kind: "hash", v }, expires: e?.expires ?? null });
  return v;
}
function memList(key: string, now: number, create: boolean): string[] | null {
  const e = memGet(key, now);
  if (e?.value.kind === "list") return e.value.v;
  if (!create) return null;
  const v: string[] = [];
  memory.set(key, { value: { kind: "list", v }, expires: e?.expires ?? null });
  return v;
}

function memExec(commands: Cmd[], now = Date.now()): unknown[] {
  return commands.map(([name, key, ...args]) => {
    const k = String(key);
    switch (name) {
      case "HSET": {
        const h = memHash(k, now, true)!;
        for (let i = 0; i + 1 < args.length; i += 2) h.set(String(args[i]), String(args[i + 1]));
        return args.length / 2;
      }
      case "HSETNX": {
        const h = memHash(k, now, true)!;
        if (h.has(String(args[0]))) return 0;
        h.set(String(args[0]), String(args[1]));
        return 1;
      }
      case "HDEL": {
        const h = memHash(k, now, false);
        let n = 0;
        for (const f of args) if (h?.delete(String(f))) n++;
        return n;
      }
      case "HINCRBY": {
        const h = memHash(k, now, true)!;
        const next = Number(h.get(String(args[0])) ?? 0) + Number(args[1]);
        h.set(String(args[0]), String(next));
        return next;
      }
      case "HGETALL": {
        const h = memHash(k, now, false);
        return h ? [...h].flat() : [];
      }
      case "RPUSH": {
        const l = memList(k, now, true)!;
        l.push(...args.map(String));
        return l.length;
      }
      case "LRANGE": {
        const l = memList(k, now, false) ?? [];
        const start = Number(args[0]);
        const stop = Number(args[1]);
        return l.slice(start, stop === -1 ? undefined : stop + 1);
      }
      case "LTRIM": {
        const l = memList(k, now, false);
        if (l) l.splice(0, Number(args[0]));
        return "OK";
      }
      case "DEL": {
        let n = 0;
        for (const key2 of [k, ...args.map(String)]) if (memory.delete(key2)) n++;
        return n;
      }
      case "PEXPIRE": {
        const e = memGet(k, now);
        if (!e) return 0;
        e.expires = now + Number(args[0]);
        return 1;
      }
      case "SET": {
        // SET key value NX PX ms — the only form used here.
        if (memGet(k, now)) return null;
        memory.set(k, { value: { kind: "str", v: String(args[0]) }, expires: now + Number(args[3]) });
        return "OK";
      }
      default:
        throw new Error(`memory store: ${String(name)} not supported`);
    }
  });
}

/** For tests: forget every in-memory room. */
export function resetCollabMemory() {
  memory.clear();
}

async function tx(commands: Cmd[], now: number): Promise<unknown[]> {
  const cfg = upstashConfig();
  return cfg ? upstashTx(cfg, commands) : memExec(commands, now);
}

// ── Rooms ─────────────────────────────────────────────────────────────────

function roomKeys(owner: string, repo: string, path: string) {
  const base = `collab:${owner.toLowerCase()}/${repo.toLowerCase()}:${path}`;
  return { meta: `${base}:meta`, log: `${base}:log`, aw: `${base}:aw`, lock: `${base}:lock` };
}

function hashFromFlat(flat: unknown): Record<string, string> {
  const out: Record<string, string> = {};
  if (!Array.isArray(flat)) return out;
  for (let i = 0; i + 1 < flat.length; i += 2) out[String(flat[i])] = String(flat[i + 1]);
  return out;
}

type LogEntry = { c: string; u: string };
function parseLog(raw: unknown): LogEntry[] {
  if (!Array.isArray(raw)) return [];
  return raw.flatMap((item) => {
    try {
      const e = JSON.parse(String(item)) as LogEntry;
      return typeof e.c === "string" && typeof e.u === "string" ? [e] : [];
    } catch {
      return [];
    }
  });
}

const b64ToBytes = (s: string) => new Uint8Array(Buffer.from(s, "base64"));
const bytesToB64 = (b: Uint8Array) => Buffer.from(b).toString("base64");

/** The room's whole document: its merged state and every update since. */
function wholeState(state: string, log: LogEntry[]): string {
  const parts = [state, ...log.map((e) => e.u)].filter(Boolean).map(b64ToBytes);
  return parts.length === 1 ? bytesToB64(parts[0]) : bytesToB64(mergeUpdates(parts));
}

function parseCommitted(raw: string | undefined): CommittedInfo | undefined {
  if (!raw) return undefined;
  try {
    return JSON.parse(raw) as CommittedInfo;
  } catch {
    return undefined;
  }
}

/**
 * One poll from one tab: record what it sent, and answer with what it has not
 * seen. See lib/workspace/collab.ts for the protocol.
 */
export async function collabExchange(
  owner: string,
  repo: string,
  req: CollabRequest,
  now = Date.now(),
): Promise<CollabResponse> {
  const keys = roomKeys(owner, repo, req.path);
  const ttl = ROOM_TTL_MS;
  const writes: Cmd[] = [];

  if (req.leave) {
    if (req.update) writes.push(["RPUSH", keys.log, JSON.stringify({ c: req.client, u: req.update })]);
    writes.push(["HDEL", keys.aw, req.client]);
    if (req.update) writes.push(["HSET", keys.meta, "touched", now]);
    await tx(writes, now);
    return { seq: 0 };
  }

  if (req.seed) {
    // Only the first seed counts; a second tab racing it gets the first one's
    // document back below and drops its own.
    writes.push(
      ["HSETNX", keys.meta, "seeder", req.client],
      ["HSETNX", keys.meta, "state", req.seed],
      ["HSETNX", keys.meta, "trimmed", 0],
      ["HSETNX", keys.meta, "sha", req.sha ?? ""],
      ["HSET", keys.meta, "touched", now],
    );
  }
  if (req.update) {
    writes.push(["RPUSH", keys.log, JSON.stringify({ c: req.client, u: req.update })]);
    writes.push(["HSET", keys.meta, "touched", now]);
  }
  if (req.committed) {
    writes.push(["HSET", keys.meta, "committed", JSON.stringify(req.committed), "sha", req.committed.sha]);
  }
  if (req.awareness) {
    writes.push(["HSET", keys.aw, req.client, JSON.stringify({ u: req.awareness, at: now })]);
  }
  for (const k of [keys.meta, keys.log, keys.aw]) writes.push(["PEXPIRE", k, ttl]);

  const reads: Cmd[] = [["HGETALL", keys.meta], ["LRANGE", keys.log, 0, -1], ["HGETALL", keys.aw]];
  const results = await tx([...writes, ...reads], now);
  const [metaFlat, logRaw, awFlat] = results.slice(writes.length);
  const meta = hashFromFlat(metaFlat);
  const log = parseLog(logRaw);
  const aw = hashFromFlat(awFlat);

  // Everybody else's cursor that is still current, and whether anyone is here.
  const awareness: string[] = [];
  const staleCursors: string[] = [];
  for (const [client, raw] of Object.entries(aw)) {
    if (client === req.client) continue;
    try {
      const entry = JSON.parse(raw) as { u: string; at: number };
      if (now - entry.at < PEER_STALE_MS) awareness.push(entry.u);
      else staleCursors.push(client);
    } catch {
      staleCursors.push(client);
    }
  }
  if (staleCursors.length > 0) void tx([["HDEL", keys.aw, ...staleCursors]], now).catch(() => {});

  // No document: whoever asks first seeds it.
  if (!meta.state) {
    return { seq: 0, empty: true, awareness };
  }

  const trimmed = Number(meta.trimmed ?? 0) || 0;
  const seq = trimmed + log.length;
  const committed = parseCommitted(meta.committed);

  if (req.seed) {
    // The seed won: the tab already has this document. It lost: take the room's.
    if (meta.seeder === req.client) return { seq, awareness, committed };
    return { seq, state: wholeState(meta.state, log), awareness, committed };
  }

  if (req.since < 0) {
    // Joining. A room on another version than the one this tab loaded, with
    // nobody in it, is a leftover — the note was committed from somewhere
    // else since, say — and taking it would quietly undo that commit at the
    // next save. So it starts afresh from what the tab loaded. With somebody
    // still in it, the room is the live document; if the note really moved
    // underneath them, their next save meets it as a conflict and asks.
    if (req.sha && meta.sha && req.sha !== meta.sha && awareness.length === 0) {
      await tx([["DEL", keys.meta, keys.log, keys.aw]], now);
      return { seq: 0, empty: true, awareness: [] };
    }
    return { seq, state: wholeState(meta.state, log), awareness, committed };
  }

  const out: CollabResponse = { seq, awareness, committed };
  if (req.since < trimmed) {
    // Behind the log: the whole document again (Yjs skips what it has).
    out.state = wholeState(meta.state, log);
  } else {
    const fresh = log.slice(req.since - trimmed).filter((e) => e.c !== req.client);
    if (fresh.length > 0) out.updates = fresh.map((e) => e.u);
  }

  if (log.length > LOG_COMPACT_AT) void compact(keys, now).catch(() => {});
  return out;
}

/**
 * Merges all but the most recent updates into the room's state. Under a short
 * lock, so two compactions can never trim the same entries twice, and on a
 * fresh read taken *inside* the lock: a snapshot from before it could be from
 * before another compaction had trimmed the log, and trimming by its count
 * would then drop updates that were never merged. Between that read and the
 * write only appends can happen, and they land after what is trimmed.
 */
async function compact(keys: ReturnType<typeof roomKeys>, now: number): Promise<void> {
  const [locked] = await tx([["SET", keys.lock, "1", "NX", "PX", 5_000]], now);
  if (locked !== "OK") return;
  try {
    const [metaFlat, logRaw] = await tx([["HGETALL", keys.meta], ["LRANGE", keys.log, 0, -1]], now);
    const meta = hashFromFlat(metaFlat);
    const log = parseLog(logRaw);
    const k = log.length - LOG_KEEP;
    if (!meta.state || k <= 0 || log.length <= LOG_COMPACT_AT) return;
    const merged = wholeState(meta.state, log.slice(0, k));
    await tx(
      [
        ["HSET", keys.meta, "state", merged],
        ["LTRIM", keys.log, k, -1],
        ["HINCRBY", keys.meta, "trimmed", k],
      ],
      now,
    );
  } finally {
    await tx([["DEL", keys.lock]], now).catch(() => {});
  }
}
