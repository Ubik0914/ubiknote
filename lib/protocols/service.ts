// The one path every protocol change goes through — the protocol screens in
// a GitHub workspace (through /api/github/protocols), the same screens in the
// local workspace (in the browser), and the MCP tools. Each of them hands
// this module a ProtocolStore for where the files live; everything else —
// checking input, the version guard, the history message, recomputing the
// metadata — happens here, once, so the three cannot drift apart.
//
// Isomorphic on purpose: no server-only imports, so the local workspace runs
// exactly this code against its own store.

import {
  checkFields,
  compileProtocol,
  computeMetadata,
  isProtocolId,
  LIMITS,
  newProtocolId,
  parseProtocol,
  protocolIdOf,
  protocolPath,
  serializeProtocol,
  applicableProtocols,
  WORKSPACE_SCOPE,
  type BrokenProtocol,
  type FieldError,
  type Protocol,
  type ProtocolInput,
  type ProtocolMetadata,
} from "@/lib/protocols/model";

/** A protocol file as the store holds it. `rev` is whatever changes when the bytes do. */
export type StoredFile = { path: string; content: string; rev: string };

export type HistoryEntry = { sha: string; message: string; author: string | null; date: string | null };

/** Where protocol files live: a repository, or this browser. */
export type ProtocolStore = {
  /** Every file directly under the protocols folder. */
  list(): Promise<StoredFile[]>;
  /**
   * Writes one file in one commit. `expectedRev` is the rev it was read at,
   * or null for a file that must not exist yet; a mismatch throws
   * ProtocolError("stale").
   */
  write(path: string, content: string, expectedRev: string | null, message: string): Promise<{ commitSha: string | null }>;
  /** Deletes one file, under the same guard. */
  remove(path: string, expectedRev: string, message: string): Promise<{ commitSha: string | null }>;
  /** The file's recent changes, newest first. Absent where nothing keeps them. */
  history?(path: string, limit: number): Promise<HistoryEntry[]>;
};

export type ProtocolErrorCode = "invalid" | "not-found" | "stale" | "limit" | "forbidden";

const STATUS: Record<ProtocolErrorCode, number> = {
  invalid: 400,
  forbidden: 403,
  "not-found": 404,
  stale: 409,
  limit: 422,
};

export class ProtocolError extends Error {
  readonly status: number;
  constructor(
    readonly code: ProtocolErrorCode,
    message: string,
    readonly fields: FieldError[] = [],
    /** For "stale": the version the protocol is at now, so the caller can re-read. */
    readonly currentVersion?: number,
  ) {
    super(message);
    this.name = "ProtocolError";
    this.status = STATUS[code];
  }
}

export type Loaded = {
  protocols: Protocol[];
  broken: BrokenProtocol[];
  revs: Map<string, string>;
};

/** Reads and parses every protocol file. A file that will not parse is reported, not thrown. */
export async function loadProtocols(store: ProtocolStore): Promise<Loaded> {
  const files = await store.list();
  const protocols: Protocol[] = [];
  const broken: BrokenProtocol[] = [];
  const revs = new Map<string, string>();
  for (const file of files) {
    const id = protocolIdOf(file.path);
    if (!id) continue;
    revs.set(id, file.rev);
    try {
      protocols.push(parseProtocol(id, file.content));
    } catch (e) {
      broken.push({ id, path: file.path, error: (e as Error).message });
    }
  }
  return { protocols, broken, revs };
}

export type ProtocolFilter = {
  type?: string;
  status?: string;
  /** Only protocols that apply to a note at this path (folder scopes included). */
  path?: string;
  /** Exactly this scope. */
  scope?: string;
  /** Words that must all appear in the name, description or text. */
  query?: string;
};

/** Every protocol matching `filter`, in precedence order (active first). */
export function filterProtocols(protocols: readonly Protocol[], filter: ProtocolFilter = {}): Protocol[] {
  const words = (filter.query ?? "").toLowerCase().split(/\s+/).filter(Boolean);
  const rank = { active: 0, draft: 1, archived: 2 } as const;
  return protocols
    .filter((p) => !filter.type || p.type === filter.type)
    .filter((p) => !filter.status || p.status === filter.status)
    .filter((p) => !filter.scope || p.scope === filter.scope)
    .filter((p) => filter.path === undefined || p.scope === WORKSPACE_SCOPE || filter.path.startsWith(p.scope))
    .filter((p) => {
      if (words.length === 0) return true;
      const hay = `${p.name}\n${p.description}\n${p.content}`.toLowerCase();
      return words.every((w) => hay.includes(w));
    })
    .sort((a, b) => {
      if (a.status !== b.status) return rank[a.status] - rank[b.status];
      const ordered = applicableProtocols([{ ...a, status: "active" }, { ...b, status: "active" }]);
      return ordered[0].id === a.id ? -1 : 1;
    });
}

function requireId(id: unknown): string {
  if (!isProtocolId(id)) {
    throw new ProtocolError("invalid", "id must be a protocol id (lowercase letters, digits and -).", [
      { field: "id", message: "is not a protocol id." },
    ]);
  }
  return id;
}

function requireVersion(v: unknown): number {
  if (typeof v !== "number" || !Number.isInteger(v) || v < 1) {
    throw new ProtocolError(
      "invalid",
      "expected_version is required: the version you read, so a change made since is not overwritten.",
      [{ field: "expected_version", message: "must be the protocol's current version number." }],
    );
  }
  return v;
}

async function getOne(store: ProtocolStore, id: string): Promise<{ protocol: Protocol; rev: string; loaded: Loaded }> {
  const loaded = await loadProtocols(store);
  const protocol = loaded.protocols.find((p) => p.id === id);
  if (!protocol) {
    const broken = loaded.broken.find((b) => b.id === id);
    if (broken) throw new ProtocolError("invalid", `${broken.path} could not be read: ${broken.error}`);
    throw new ProtocolError("not-found", `No protocol "${id}".`);
  }
  return { protocol, rev: loaded.revs.get(id) ?? "", loaded };
}

export async function getProtocol(store: ProtocolStore, rawId: unknown): Promise<Protocol> {
  return (await getOne(store, requireId(rawId))).protocol;
}

export type Changed = { protocol: Protocol; commitSha: string | null; metadata: ProtocolMetadata };

export async function createProtocol(
  store: ProtocolStore,
  input: ProtocolInput,
  now: Date = new Date(),
): Promise<Changed> {
  const { value, errors } = checkFields(input, true);
  if (errors.length > 0) throw new ProtocolError("invalid", "The protocol is not valid.", errors);
  const loaded = await loadProtocols(store);
  if (loaded.revs.size >= LIMITS.count) {
    throw new ProtocolError("limit", `A workspace holds at most ${LIMITS.count} protocols.`);
  }
  const stamp = now.toISOString();
  const protocol: Protocol = {
    ...(value as Omit<Protocol, "id" | "version" | "created_at" | "updated_at">),
    id: newProtocolId(value.name!, new Set(loaded.revs.keys())),
    version: 1,
    created_at: stamp,
    updated_at: stamp,
  };
  const { commitSha } = await store.write(
    protocolPath(protocol.id),
    serializeProtocol(protocol),
    null,
    `Protocol: create "${protocol.name}"`,
  );
  const metadata = await computeMetadata([...loaded.protocols, protocol], loaded.broken);
  return { protocol, commitSha, metadata };
}

export async function updateProtocol(
  store: ProtocolStore,
  rawId: unknown,
  input: ProtocolInput,
  expectedVersion: unknown,
  now: Date = new Date(),
): Promise<Changed & { changed: boolean }> {
  const id = requireId(rawId);
  const expected = requireVersion(expectedVersion);
  const { value, errors } = checkFields(input, false);
  if (errors.length > 0) throw new ProtocolError("invalid", "The change is not valid.", errors);
  const { protocol: current, rev, loaded } = await getOne(store, id);
  if (current.version !== expected) {
    throw new ProtocolError(
      "stale",
      `"${id}" is at version ${current.version}, not ${expected}: it changed after you read it. Read it again and redo the change.`,
      [],
      current.version,
    );
  }
  const merged = { ...current, ...value };
  const same = serializeProtocol(merged) === serializeProtocol(current);
  if (same) {
    return { protocol: current, commitSha: null, changed: false, metadata: await computeMetadata(loaded.protocols, loaded.broken) };
  }
  const next: Protocol = { ...merged, version: current.version + 1, updated_at: now.toISOString() };
  const what = value.status && value.status !== current.status && Object.keys(value).length === 1
    ? value.status === "archived" ? "archive" : value.status === "active" ? "activate" : "set to draft"
    : "update";
  const { commitSha } = await store.write(
    protocolPath(id),
    serializeProtocol(next),
    rev,
    `Protocol: ${what} "${next.name}" (v${next.version})`,
  );
  const others = loaded.protocols.filter((p) => p.id !== id);
  return { protocol: next, commitSha, changed: true, metadata: await computeMetadata([...others, next], loaded.broken) };
}

export async function deleteProtocol(
  store: ProtocolStore,
  rawId: unknown,
  expectedVersion: unknown,
): Promise<{ id: string; commitSha: string | null; metadata: ProtocolMetadata }> {
  const id = requireId(rawId);
  const expected = requireVersion(expectedVersion);
  const { protocol, rev, loaded } = await getOne(store, id);
  if (protocol.version !== expected) {
    throw new ProtocolError(
      "stale",
      `"${id}" is at version ${protocol.version}, not ${expected}: it changed after you read it.`,
      [],
      protocol.version,
    );
  }
  const { commitSha } = await store.remove(protocolPath(id), rev, `Protocol: delete "${protocol.name}"`);
  const metadata = await computeMetadata(loaded.protocols.filter((p) => p.id !== id), loaded.broken);
  return { id, commitSha, metadata };
}

/**
 * The workspace's protocol state, checked. With `candidate`, also checks a
 * protocol that has not been saved — new (no `id`) or a change to an
 * existing one — and reports what saving it would add to the issues.
 */
export async function validateProtocols(
  store: ProtocolStore,
  candidate?: ProtocolInput & { id?: unknown },
): Promise<{ valid: boolean; fields: FieldError[]; metadata: ProtocolMetadata }> {
  const loaded = await loadProtocols(store);
  if (!candidate) {
    const metadata = await computeMetadata(loaded.protocols, loaded.broken);
    return { valid: metadata.status !== "error", fields: [], metadata };
  }
  const existing = candidate.id === undefined ? undefined : loaded.protocols.find((p) => p.id === requireId(candidate.id));
  if (candidate.id !== undefined && !existing) throw new ProtocolError("not-found", `No protocol "${String(candidate.id)}".`);
  const { value, errors } = checkFields(candidate, !existing);
  const stamp = new Date(0).toISOString();
  const draft: Protocol = existing
    ? { ...existing, ...value }
    : ({ name: "", type: "core", description: "", content: "", scope: WORKSPACE_SCOPE, priority: 50, status: "draft", ...value, id: "candidate", version: 1, created_at: stamp, updated_at: stamp } as Protocol);
  const set = [...loaded.protocols.filter((p) => p.id !== draft.id), draft];
  const metadata = await computeMetadata(set, loaded.broken);
  return { valid: errors.length === 0 && metadata.status !== "error", fields: errors, metadata };
}

export async function protocolMetadata(store: ProtocolStore): Promise<ProtocolMetadata> {
  const loaded = await loadProtocols(store);
  return computeMetadata(loaded.protocols, loaded.broken);
}

/** Everything a client needs to follow the workspace's protocol, in one read. */
export async function workspaceProtocol(store: ProtocolStore): Promise<{
  text: string;
  protocols: Protocol[];
  metadata: ProtocolMetadata;
}> {
  const loaded = await loadProtocols(store);
  return {
    text: compileProtocol(loaded.protocols),
    protocols: applicableProtocols(loaded.protocols),
    metadata: await computeMetadata(loaded.protocols, loaded.broken),
  };
}

export async function protocolHistory(store: ProtocolStore, rawId: unknown, limit = 20): Promise<HistoryEntry[] | null> {
  const id = requireId(rawId);
  if (!store.history) return null;
  return store.history(protocolPath(id), Math.max(1, Math.min(limit, 50)));
}

/** A store held in memory: for tests, and the shape every real store follows. */
export function memoryStore(initial: Record<string, string> = {}): ProtocolStore & { files: Map<string, string> } {
  const files = new Map(Object.entries(initial));
  let n = 0;
  const revOf = (content: string) => `${content.length}:${hashish(content)}`;
  return {
    files,
    async list() {
      return [...files].map(([path, content]) => ({ path, content, rev: revOf(content) }));
    },
    async write(path, content, expectedRev) {
      const cur = files.get(path);
      if (expectedRev === null ? cur !== undefined : cur === undefined || revOf(cur) !== expectedRev) {
        throw new ProtocolError("stale", `${path} changed since it was read.`);
      }
      files.set(path, content);
      return { commitSha: `c${++n}` };
    },
    async remove(path, expectedRev) {
      const cur = files.get(path);
      if (cur === undefined || revOf(cur) !== expectedRev) throw new ProtocolError("stale", `${path} changed since it was read.`);
      files.delete(path);
      return { commitSha: `c${++n}` };
    },
  };
}

function hashish(s: string): number {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (Math.imul(31, h) + s.charCodeAt(i)) | 0;
  return h;
}
