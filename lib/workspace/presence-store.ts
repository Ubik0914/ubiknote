import "server-only";

import {
  decodeEntry,
  entryField,
  freshEntries,
  STALE_AFTER_MS,
  type PresenceEntry,
} from "@/lib/workspace/presence";

// Where presence reports live between heartbeats (lib/workspace/presence.ts).
//
// The same two-tier arrangement as the rate limiter (lib/security/rate-limit.ts):
// with UPSTASH_REDIS_REST_URL / _TOKEN set, one Redis hash per repository that
// every serverless instance reads and writes; without them, or while Redis is
// unreachable, a Map in this instance. The Map is honest about what it is —
// two people routed to different instances will not see each other — and it is
// still right for a single-instance deployment and for local development.
// Presence is advisory, so degrading never blocks anything: the worst case is
// that somebody is not shown.
//
// One hash per repository, one field per tab: `presence:<owner>/<repo>` →
// `<login>:<client>` → the entry as JSON. The hash expires a little after the
// last report anywhere in it, so a repository nobody has open leaves nothing
// behind. Individual stale fields are removed by whoever next reads the hash.

const KEY_TTL_MS = STALE_AFTER_MS * 2;

function storeKey(owner: string, repo: string): string {
  return `presence:${owner.toLowerCase()}/${repo.toLowerCase()}`;
}

function upstashConfig(): { url: string; token: string } | null {
  const url = process.env.UPSTASH_REDIS_REST_URL;
  const token = process.env.UPSTASH_REDIS_REST_TOKEN;
  if (!url || !token) return null;
  return { url: url.replace(/\/$/, ""), token };
}

async function pipeline(
  cfg: { url: string; token: string },
  commands: (string | number)[][],
): Promise<unknown[]> {
  const res = await fetch(`${cfg.url}/pipeline`, {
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

/** HGETALL's flat [field, value, field, value, …] as entries. */
function entriesFromFlat(flat: unknown): Array<{ field: string; entry: PresenceEntry | null }> {
  if (!Array.isArray(flat)) return [];
  const out: Array<{ field: string; entry: PresenceEntry | null }> = [];
  for (let i = 0; i + 1 < flat.length; i += 2) {
    out.push({ field: String(flat[i]), entry: decodeEntry(flat[i + 1]) });
  }
  return out;
}

// ── In-memory fallback ────────────────────────────────────────────────────

const memory = new Map<string, Map<string, PresenceEntry>>();

function memoryWrite(key: string, entry: PresenceEntry | null, field: string, now: number) {
  let hash = memory.get(key);
  if (!hash) {
    hash = new Map();
    memory.set(key, hash);
  }
  if (entry) hash.set(field, entry);
  else hash.delete(field);
  for (const [f, e] of hash) {
    if (now - e.at >= STALE_AFTER_MS) hash.delete(f);
  }
  if (hash.size === 0) memory.delete(key);
  return [...(memory.get(key)?.values() ?? [])];
}

/** For tests: forget every in-memory report. */
export function resetPresenceMemory() {
  memory.clear();
}

// ── The one operation ─────────────────────────────────────────────────────

/**
 * Records one tab's report (or, with `entry` null, removes it — the tab closed
 * or moved on) and returns every report on the repository that still counts,
 * this tab's own included. The caller decides what to show.
 */
export async function recordPresence(
  owner: string,
  repo: string,
  login: string,
  client: string,
  entry: PresenceEntry | null,
  now = Date.now(),
): Promise<PresenceEntry[]> {
  const key = storeKey(owner, repo);
  const field = entryField(login, client);
  const cfg = upstashConfig();
  if (cfg) {
    try {
      const write: (string | number)[] = entry
        ? ["HSET", key, field, JSON.stringify(entry)]
        : ["HDEL", key, field];
      const [, , flat] = await pipeline(cfg, [
        write,
        ["PEXPIRE", key, KEY_TTL_MS],
        ["HGETALL", key],
      ]);
      const all = entriesFromFlat(flat);
      const stale = all
        .filter(({ entry: e }) => !e || now - e.at >= STALE_AFTER_MS)
        .map(({ field: f }) => f);
      if (stale.length > 0) {
        // Not awaited for the answer: the reply below already leaves them out.
        void pipeline(cfg, [["HDEL", key, ...stale]]).catch(() => {});
      }
      return freshEntries(
        all.flatMap(({ entry: e }) => (e ? [e] : [])),
        now,
      );
    } catch {
      // Fall through to this instance's memory: advisory data, never a failure.
    }
  }
  return freshEntries(memoryWrite(key, entry, field, now), now);
}
