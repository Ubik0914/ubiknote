import "server-only";

import { EMPTY_CONFIG, type PublishConfig } from "@/lib/publish/publish";

// Where published pages live (#867): copies of notes and their images, read
// by the public page without any token.
//
// With UPSTASH_REDIS_REST_URL / _TOKEN set, Redis — shared by every serverless
// instance and kept across deploys. Without them, a Map in this process, which
// is right for development and a single long-running server but would lose
// pages on a serverless deployment, so there publishing says it is
// unavailable instead (`publishAvailable`).
//
// Keys, per workspace (owner/repo lower-cased):
//   pub:cfg:<w>          the rules (PublishConfig as JSON)
//   pub:pages:<w>        hash: note path → { content, updatedAt } as JSON
//   pub:assets:<w>       hash: image path → { type, data (base64), sha } as JSON
//   pub:asset-sha:<w>    hash: image path → blob sha (to list without the bytes)

/** A copied note, with the images it showed when copied. */
export type StoredPage = { content: string; updatedAt: number; assets?: string[] };
/** A copied image: its type, bytes as base64, and the blob it was copied from. */
export type StoredAsset = { type: string; data: string; sha?: string };

function workspaceKey(owner: string, repo: string): string {
  return `${owner.toLowerCase()}/${repo.toLowerCase()}`;
}

function upstash(): { url: string; token: string } | null {
  const url = process.env.UPSTASH_REDIS_REST_URL;
  const token = process.env.UPSTASH_REDIS_REST_TOKEN;
  if (!url || !token) return null;
  return { url: url.replace(/\/$/, ""), token };
}

/** Whether pages can be kept anywhere that lasts. */
export function publishAvailable(): boolean {
  return !!upstash() || process.env.NODE_ENV !== "production" || process.env.PUBLISH_MEMORY === "1";
}

async function redis(commands: (string | number)[][]): Promise<unknown[]> {
  const cfg = upstash()!;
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

// ── In-process fallback ──────────────────────────────────────────────────

type MemoryWorkspace = {
  config: PublishConfig | null;
  pages: Map<string, StoredPage>;
  assets: Map<string, StoredAsset>;
};
// On globalThis: route handlers and pages are separate bundles, each with its
// own copy of this module, and they must see the same pages.
const memory: Map<string, MemoryWorkspace> = ((globalThis as { __axisnotePublish?: Map<string, MemoryWorkspace> }).__axisnotePublish ??=
  new Map());

function mem(w: string): MemoryWorkspace {
  let m = memory.get(w);
  if (!m) {
    m = { config: null, pages: new Map(), assets: new Map() };
    memory.set(w, m);
  }
  return m;
}

/** For tests. */
export function resetPublishMemory(): void {
  memory.clear();
}

function parse<T>(raw: unknown): T | null {
  if (typeof raw !== "string") return null;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

// ── The rules ────────────────────────────────────────────────────────────

export async function readConfig(owner: string, repo: string): Promise<PublishConfig> {
  const w = workspaceKey(owner, repo);
  if (!upstash()) return mem(w).config ?? EMPTY_CONFIG;
  const [raw] = await redis([["GET", `pub:cfg:${w}`]]);
  const c = parse<Partial<PublishConfig>>(raw);
  return c
    ? {
        notes: Array.isArray(c.notes) ? c.notes : [],
        folders: Array.isArray(c.folders) ? c.folders : [],
        indexable: c.indexable === true,
        branch: typeof c.branch === "string" ? c.branch : "",
      }
    : EMPTY_CONFIG;
}

export async function writeConfig(owner: string, repo: string, config: PublishConfig): Promise<void> {
  const w = workspaceKey(owner, repo);
  const empty = config.notes.length === 0 && config.folders.length === 0 && !config.indexable;
  if (!upstash()) {
    mem(w).config = empty ? null : config;
    return;
  }
  await redis([empty ? ["DEL", `pub:cfg:${w}`] : ["SET", `pub:cfg:${w}`, JSON.stringify(config)]]);
}

// ── Pages ────────────────────────────────────────────────────────────────

export async function readPage(owner: string, repo: string, path: string): Promise<StoredPage | null> {
  const w = workspaceKey(owner, repo);
  if (!upstash()) return mem(w).pages.get(path) ?? null;
  const [raw] = await redis([["HGET", `pub:pages:${w}`, path]]);
  return parse<StoredPage>(raw);
}

/** Every copied page, for collecting the images none of them shows any more. */
export async function readAllPages(owner: string, repo: string): Promise<Map<string, StoredPage>> {
  const w = workspaceKey(owner, repo);
  if (!upstash()) return new Map(mem(w).pages);
  const [raw] = await redis([["HGETALL", `pub:pages:${w}`]]);
  const out = new Map<string, StoredPage>();
  if (Array.isArray(raw)) {
    for (let i = 0; i + 1 < raw.length; i += 2) {
      const page = parse<StoredPage>(raw[i + 1]);
      if (page) out.set(String(raw[i]), page);
    }
  }
  return out;
}

/** Every published note's path. */
export async function listPages(owner: string, repo: string): Promise<string[]> {
  const w = workspaceKey(owner, repo);
  if (!upstash()) return [...mem(w).pages.keys()].sort();
  const [raw] = await redis([["HKEYS", `pub:pages:${w}`]]);
  return Array.isArray(raw) ? raw.map(String).sort() : [];
}

export async function writePages(
  owner: string,
  repo: string,
  put: Record<string, StoredPage>,
  remove: readonly string[],
): Promise<void> {
  const w = workspaceKey(owner, repo);
  if (!upstash()) {
    const m = mem(w);
    for (const p of remove) m.pages.delete(p);
    for (const [p, page] of Object.entries(put)) m.pages.set(p, page);
    return;
  }
  if (remove.length) await redis([["HDEL", `pub:pages:${w}`, ...remove]]);
  // A request per few pages keeps each well under Upstash's size cap.
  const entries = Object.entries(put);
  for (let i = 0; i < entries.length; i += 20) {
    const flat = entries.slice(i, i + 20).flatMap(([p, page]) => [p, JSON.stringify(page)]);
    await redis([["HSET", `pub:pages:${w}`, ...flat]]);
  }
}

// ── Images ───────────────────────────────────────────────────────────────

export async function readAsset(owner: string, repo: string, path: string): Promise<StoredAsset | null> {
  const w = workspaceKey(owner, repo);
  if (!upstash()) return mem(w).assets.get(path) ?? null;
  const [raw] = await redis([["HGET", `pub:assets:${w}`, path]]);
  return parse<StoredAsset>(raw);
}

/** Every copied image, with the blob it was copied from. */
export async function listAssets(owner: string, repo: string): Promise<Map<string, string>> {
  const w = workspaceKey(owner, repo);
  if (!upstash()) return new Map([...mem(w).assets].map(([p, a]) => [p, a.sha ?? ""]));
  // HKEYS, then the shas: the values are the images themselves, too big to list.
  const [keys] = await redis([["HKEYS", `pub:assets:${w}`]]);
  const out = new Map<string, string>();
  const [shas] = Array.isArray(keys) && keys.length ? await redis([["HMGET", `pub:asset-sha:${w}`, ...keys.map(String)]]) : [[]];
  if (Array.isArray(keys)) keys.forEach((k, i) => out.set(String(k), Array.isArray(shas) && typeof shas[i] === "string" ? (shas[i] as string) : ""));
  return out;
}

export async function writeAssets(
  owner: string,
  repo: string,
  put: Record<string, StoredAsset>,
  remove: readonly string[],
): Promise<void> {
  const w = workspaceKey(owner, repo);
  if (!upstash()) {
    const m = mem(w);
    for (const p of remove) m.assets.delete(p);
    for (const [p, a] of Object.entries(put)) m.assets.set(p, a);
    return;
  }
  if (remove.length) {
    await redis([
      ["HDEL", `pub:assets:${w}`, ...remove],
      ["HDEL", `pub:asset-sha:${w}`, ...remove],
    ]);
  }
  // One image per request: an image can be most of a megabyte.
  for (const [p, a] of Object.entries(put)) {
    await redis([
      ["HSET", `pub:assets:${w}`, p, JSON.stringify(a)],
      ["HSET", `pub:asset-sha:${w}`, p, a.sha ?? ""],
    ]);
  }
}
