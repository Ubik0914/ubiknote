// Workspace Protocol: the workspace's own operating rules — principles,
// instructions, constraints, workflows, reference — kept in the workspace,
// read the same way by the people who work in it and by every AI client that
// connects to it.
//
// This module is the data model and nothing else: parsing a protocol file,
// writing one, checking input, ordering protocols by precedence, finding the
// pairs whose order is undecided, and computing the metadata. It imports no
// storage, no network and no React, so the same rules run in the browser
// (the local workspace), in the API routes, and behind the MCP tools —
// lib/protocols/service.ts is the one place that puts them together.
//
// A protocol is one Markdown file, `.workspace-md/protocols/<id>.md`:
//
//   ---
//   name: Naming notes
//   type: constraint
//   description: How notes are named
//   scope: /
//   priority: 50
//   status: active
//   version: 3
//   created_at: 2026-12-19T00:00:00.000Z
//   updated_at: 2026-12-19T00:00:00.000Z
//   ---
//   Name a note by its subject…
//
// Plain frontmatter and Markdown, so the folder reads without this app.

import { CORE_SCHEMA, dump, load } from "js-yaml";

import { PROTOCOLS_DIR } from "@/lib/workspace/config-dir";

/** Bumped only when the file format changes in a way old readers would misread. */
export const PROTOCOL_SCHEMA_VERSION = 1;

/** The kinds offered first. `type` is open: any short lowercase word is accepted. */
export const BUILTIN_PROTOCOL_TYPES = [
  "core",
  "instruction",
  "constraint",
  "workflow",
  "reference",
] as const;

export const PROTOCOL_STATUSES = ["active", "draft", "archived"] as const;
export type ProtocolStatus = (typeof PROTOCOL_STATUSES)[number];

/** The whole workspace. Any other scope is a folder, written `folder/sub/`. */
export const WORKSPACE_SCOPE = "/";

export const MIN_PRIORITY = 0;
export const MAX_PRIORITY = 100;
export const DEFAULT_PRIORITY = 50;

export const LIMITS = {
  name: 80,
  description: 300,
  /** A protocol is read ahead of every conversation; a long one is a cost on each. */
  content: 32 * 1024,
  type: 32,
  scope: 200,
  /** How many protocols a workspace may hold. */
  count: 200,
} as const;

export type Protocol = {
  id: string;
  name: string;
  type: string;
  description: string;
  content: string;
  scope: string;
  priority: number;
  status: ProtocolStatus;
  version: number;
  created_at: string;
  updated_at: string;
};

/** The fields a person or a client may set; the rest are kept by the system. */
export type ProtocolInput = {
  name?: unknown;
  type?: unknown;
  description?: unknown;
  content?: unknown;
  scope?: unknown;
  priority?: unknown;
  status?: unknown;
};

export type FieldError = { field: string; message: string };

/** A protocol file that could not be read as one. */
export type BrokenProtocol = { id: string; path: string; error: string };

// ── Files ───────────────────────────────────────────────────────────────────

const ID_RE = /^[a-z0-9][a-z0-9-]{0,63}$/;

export function isProtocolId(id: unknown): id is string {
  return typeof id === "string" && ID_RE.test(id);
}

export function protocolPath(id: string): string {
  if (!isProtocolId(id)) throw new Error(`Invalid protocol id: ${String(id)}`);
  return `${PROTOCOLS_DIR}/${id}.md`;
}

/** The id a path names, or null for anything that is not a protocol file. */
export function protocolIdOf(path: string): string | null {
  if (!path.startsWith(`${PROTOCOLS_DIR}/`)) return null;
  const rest = path.slice(PROTOCOLS_DIR.length + 1);
  if (!rest.endsWith(".md")) return null;
  const id = rest.slice(0, -3);
  return isProtocolId(id) ? id : null;
}

const FRONTMATTER_RE = /^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/;

/** Reads one protocol file. Throws with a readable reason when it is not one. */
export function parseProtocol(id: string, raw: string): Protocol {
  const m = FRONTMATTER_RE.exec(raw);
  if (!m) throw new Error("The file has no frontmatter block.");
  let data: unknown;
  try {
    // Not JSON_SCHEMA: since js-yaml 5 it reads an empty value as "" and `~` as
    // text, so a field left blank would no longer fall back to its default.
    data = load(m[1], { schema: CORE_SCHEMA });
  } catch (e) {
    throw new Error(`The frontmatter is not valid YAML: ${(e as Error).message.split("\n")[0]}`);
  }
  if (!data || typeof data !== "object" || Array.isArray(data)) {
    throw new Error("The frontmatter is not a set of fields.");
  }
  const d = data as Record<string, unknown>;
  const content = raw.slice(m[0].length).replace(/^\r?\n/, "");
  const { value, errors } = checkFields(
    {
      name: d.name,
      type: d.type,
      description: d.description ?? "",
      content,
      scope: d.scope ?? WORKSPACE_SCOPE,
      priority: d.priority ?? DEFAULT_PRIORITY,
      status: d.status ?? "draft",
    },
    true,
  );
  if (errors.length > 0) {
    throw new Error(errors.map((e) => `${e.field}: ${e.message}`).join("; "));
  }
  const version = d.version;
  if (typeof version !== "number" || !Number.isInteger(version) || version < 1) {
    throw new Error("version: must be a whole number of 1 or more.");
  }
  const created = isoOrNull(d.created_at);
  const updated = isoOrNull(d.updated_at);
  if (!created || !updated) throw new Error("created_at and updated_at must be ISO dates.");
  return { id, ...(value as Omit<Protocol, "id" | "version" | "created_at" | "updated_at">), version, created_at: created, updated_at: updated };
}

/** Writes one protocol file: fields in a fixed order, then the body. */
export function serializeProtocol(p: Protocol): string {
  const fields = {
    name: p.name,
    type: p.type,
    description: p.description,
    scope: p.scope,
    priority: p.priority,
    status: p.status,
    version: p.version,
    created_at: p.created_at,
    updated_at: p.updated_at,
  };
  const head = dump(fields, { lineWidth: -1, noRefs: true, quoteStyle: "double" });
  const body = p.content === "" || p.content.endsWith("\n") ? p.content : `${p.content}\n`;
  return `---\n${head}---\n${body}`;
}

function isoOrNull(v: unknown): string | null {
  if (typeof v !== "string") return null;
  const t = Date.parse(v);
  return Number.isNaN(t) ? null : new Date(t).toISOString();
}

// ── Input ───────────────────────────────────────────────────────────────────

const TYPE_RE = /^[a-z][a-z0-9-]*$/;

/**
 * A folder scope, normalised to `a/b/`, or the workspace scope `/`. Null when
 * it names nothing a workspace could hold: `..`, a hidden folder, a file.
 */
export function normalizeScope(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  if (trimmed === "" || trimmed === WORKSPACE_SCOPE) return WORKSPACE_SCOPE;
  const parts = trimmed.replace(/\\/g, "/").split("/").filter((s) => s !== "");
  if (parts.length === 0) return WORKSPACE_SCOPE;
  for (const part of parts) {
    if (part === "." || part === ".." || part.startsWith(".")) return null;
     
    if (/[\u0000-\u001f\u007f]/.test(part)) return null;
  }
  return `${parts.join("/")}/`;
}

function hasControlChars(s: string): boolean {
  // Tab and newline are text; the rest of C0, DEL and the bidi overrides are not.
   
  return /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f\u202a-\u202e\u2066-\u2069]/.test(s);
}

/**
 * Checks and normalises the fields a caller may set. `complete` requires
 * every field that has no default (a new protocol, or a file being read);
 * otherwise only the fields present are checked (an update).
 */
export function checkFields(
  input: ProtocolInput,
  complete: boolean,
): { value: Partial<Omit<Protocol, "id" | "version" | "created_at" | "updated_at">>; errors: FieldError[] } {
  const errors: FieldError[] = [];
  const value: Partial<Protocol> = {};
  const present = (k: keyof ProtocolInput) => input[k] !== undefined;

  if (present("name") || complete) {
    const name = typeof input.name === "string" ? input.name.trim() : "";
    if (!name) errors.push({ field: "name", message: "is required." });
    else if (name.length > LIMITS.name) errors.push({ field: "name", message: `must be ${LIMITS.name} characters or fewer.` });
    else if (hasControlChars(name) || name.includes("\n")) errors.push({ field: "name", message: "must be one line of text." });
    else value.name = name;
  }
  if (present("type") || complete) {
    const type = typeof input.type === "string" ? input.type.trim() : "";
    if (!type) errors.push({ field: "type", message: "is required." });
    else if (type.length > LIMITS.type || !TYPE_RE.test(type)) {
      errors.push({ field: "type", message: "must be a lowercase word (a–z, 0–9, -), such as core or constraint." });
    } else value.type = type;
  }
  if (present("description") || complete) {
    const description = input.description ?? "";
    if (typeof description !== "string") errors.push({ field: "description", message: "must be text." });
    else if (description.trim().length > LIMITS.description) {
      errors.push({ field: "description", message: `must be ${LIMITS.description} characters or fewer.` });
    } else if (hasControlChars(description) || description.trim().includes("\n")) {
      errors.push({ field: "description", message: "must be one line of text." });
    } else value.description = description.trim();
  }
  if (present("content") || complete) {
    const content = input.content ?? "";
    if (typeof content !== "string") errors.push({ field: "content", message: "must be text." });
    else if (new TextEncoder().encode(content).length > LIMITS.content) {
      errors.push({ field: "content", message: `must be ${LIMITS.content / 1024} KB or smaller.` });
    } else if (hasControlChars(content.replace(/\r/g, ""))) {
      errors.push({ field: "content", message: "contains control characters." });
    } else {
      // One canonical form, so a file read back equals what was written:
      // Unix newlines, no trailing blank lines, one final newline.
      const text = content.replace(/\r\n?/g, "\n").replace(/\s+$/, "");
      value.content = text ? `${text}\n` : "";
    }
  }
  if (present("scope") || complete) {
    const scope = normalizeScope(input.scope ?? WORKSPACE_SCOPE);
    if (!scope || scope.length > LIMITS.scope) {
      errors.push({ field: "scope", message: 'must be "/" (the whole workspace) or a folder such as "Daily/".' });
    } else value.scope = scope;
  }
  if (present("priority") || complete) {
    const priority = input.priority ?? DEFAULT_PRIORITY;
    if (typeof priority !== "number" || !Number.isInteger(priority) || priority < MIN_PRIORITY || priority > MAX_PRIORITY) {
      errors.push({ field: "priority", message: `must be a whole number from ${MIN_PRIORITY} to ${MAX_PRIORITY}.` });
    } else value.priority = priority;
  }
  if (present("status") || complete) {
    const status = input.status ?? "draft";
    if (typeof status !== "string" || !(PROTOCOL_STATUSES as readonly string[]).includes(status)) {
      errors.push({ field: "status", message: "must be active, draft or archived." });
    } else value.status = status as ProtocolStatus;
  }
  return { value, errors };
}

/**
 * An id for a new protocol: the name's ASCII words when it has any, then a
 * short random tail so two protocols named alike never collide.
 */
export function newProtocolId(name: string, taken: ReadonlySet<string>, random: () => number = Math.random): string {
  const base = name
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40)
    .replace(/-+$/, "");
  for (;;) {
    const tail = Math.floor(random() * 36 ** 4).toString(36).padStart(4, "0");
    const id = base ? `${base}-${tail}` : `protocol-${tail}`;
    if (!taken.has(id)) return id;
  }
}

// ── Precedence ──────────────────────────────────────────────────────────────

/** How many folders deep a scope reaches: 0 for the whole workspace. */
export function scopeDepth(scope: string): number {
  return scope === WORKSPACE_SCOPE ? 0 : scope.split("/").filter(Boolean).length;
}

/** True when a protocol with `scope` applies to a note at `path`. */
export function scopeCovers(scope: string, path: string): boolean {
  return scope === WORKSPACE_SCOPE || path.startsWith(scope);
}

/**
 * The order protocols are applied in, first = wins a disagreement.
 *
 *  1. A narrower scope before a wider one: a rule for one folder is the
 *     exception to the workspace-wide rule, not the other way round.
 *  2. Then the higher priority.
 *  3. Then — and only to keep the list stable — by name and id. Two active
 *     protocols that reach this step have no decided order, and
 *     `findUnorderedPairs` reports them; nothing here pretends otherwise.
 *
 * `type` takes no part: it says what kind of rule a protocol is, not how
 * much it weighs.
 */
export function compareByPrecedence(a: Protocol, b: Protocol): number {
  return (
    scopeDepth(b.scope) - scopeDepth(a.scope) ||
    b.priority - a.priority ||
    a.name.localeCompare(b.name) ||
    a.id.localeCompare(b.id)
  );
}

/** The active protocols that apply at `path` (or everywhere), in precedence order. */
export function applicableProtocols(protocols: readonly Protocol[], path?: string): Protocol[] {
  return protocols
    .filter((p) => p.status === "active" && (path === undefined || scopeCovers(p.scope, path)))
    .sort(compareByPrecedence);
}

export type UnorderedPair = { a: string; b: string; scope: string; priority: number };

/**
 * Active protocols whose order nothing decides: the same scope and the same
 * priority. Whether their texts actually disagree is for a reader to judge;
 * what is certain is that, if they do, there is no rule for which one wins.
 */
export function findUnorderedPairs(protocols: readonly Protocol[]): UnorderedPair[] {
  const active = protocols.filter((p) => p.status === "active");
  const pairs: UnorderedPair[] = [];
  for (let i = 0; i < active.length; i++) {
    for (let j = i + 1; j < active.length; j++) {
      const a = active[i];
      const b = active[j];
      if (a.scope === b.scope && a.priority === b.priority) {
        const [x, y] = a.id < b.id ? [a, b] : [b, a];
        pairs.push({ a: x.id, b: y.id, scope: a.scope, priority: a.priority });
      }
    }
  }
  return pairs.sort((p, q) => p.a.localeCompare(q.a) || p.b.localeCompare(q.b));
}

// ── Metadata ────────────────────────────────────────────────────────────────

export type ProtocolIssue = {
  level: "error" | "warning";
  code: "unreadable" | "unordered" | "duplicate-name" | "empty-content";
  message: string;
  ids: string[];
};

export type ProtocolMetadata = {
  schema_version: number;
  /** Changes whenever any protocol changes: the first 12 characters of the hash. */
  protocol_version: string;
  /** The newest `updated_at`, or null for a workspace with none. */
  updated_at: string | null;
  /** SHA-256 over every protocol, canonically written. Checks integrity, not authorship. */
  content_hash: string;
  /** "ok", or the worst issue found: "warning" or "error". "empty" when there are none. */
  status: "ok" | "warning" | "error" | "empty";
  counts: { total: number; active: number; draft: number; archived: number; byType: Record<string, number> };
  issues: ProtocolIssue[];
};

/** The text the hash is taken over: each protocol as it would be written, by id. */
export function canonicalText(protocols: readonly Protocol[]): string {
  return [...protocols]
    .sort((a, b) => a.id.localeCompare(b.id))
    .map((p) => `${p.id}\n${serializeProtocol(p)}`)
    .join("\u0000");
}

export async function sha256Hex(text: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
}

/** Everything that is wrong or undecided, from the files as they are. */
export function findIssues(protocols: readonly Protocol[], broken: readonly BrokenProtocol[]): ProtocolIssue[] {
  const issues: ProtocolIssue[] = broken.map((b) => ({
    level: "error" as const,
    code: "unreadable" as const,
    message: `${b.path} could not be read: ${b.error}`,
    ids: [b.id],
  }));
  for (const pair of findUnorderedPairs(protocols)) {
    issues.push({
      level: "warning",
      code: "unordered",
      message: `"${pair.a}" and "${pair.b}" have the same scope (${pair.scope}) and priority (${pair.priority}); which one wins is undecided.`,
      ids: [pair.a, pair.b],
    });
  }
  const byName = new Map<string, string[]>();
  for (const p of protocols) {
    if (p.status === "archived") continue;
    const key = p.name.toLowerCase();
    byName.set(key, [...(byName.get(key) ?? []), p.id]);
  }
  for (const ids of byName.values()) {
    if (ids.length > 1) {
      issues.push({ level: "warning", code: "duplicate-name", message: `${ids.length} protocols share one name.`, ids: ids.sort() });
    }
  }
  for (const p of protocols) {
    if (p.status === "active" && p.content.trim() === "") {
      issues.push({ level: "warning", code: "empty-content", message: `"${p.id}" is active but has no text.`, ids: [p.id] });
    }
  }
  return issues;
}

/** The metadata, computed from the protocols themselves — never stored, never stale. */
export async function computeMetadata(
  protocols: readonly Protocol[],
  broken: readonly BrokenProtocol[] = [],
): Promise<ProtocolMetadata> {
  const content_hash = await sha256Hex(canonicalText(protocols));
  const issues = findIssues(protocols, broken);
  const byType: Record<string, number> = {};
  const counts = { total: protocols.length, active: 0, draft: 0, archived: 0, byType };
  let updated: string | null = null;
  for (const p of protocols) {
    counts[p.status] += 1;
    byType[p.type] = (byType[p.type] ?? 0) + 1;
    if (!updated || p.updated_at > updated) updated = p.updated_at;
  }
  const status =
    issues.some((i) => i.level === "error")
      ? "error"
      : issues.length > 0
        ? "warning"
        : protocols.length === 0
          ? "empty"
          : "ok";
  return {
    schema_version: PROTOCOL_SCHEMA_VERSION,
    protocol_version: content_hash.slice(0, 12),
    updated_at: updated,
    content_hash,
    status,
    counts,
    issues,
  };
}

// ── The whole protocol, as one text ─────────────────────────────────────────

/**
 * The active protocols as one Markdown document, in precedence order, with
 * the precedence rule stated at the top so a reader — a person or a model —
 * does not have to know it from somewhere else.
 */
export function compileProtocol(protocols: readonly Protocol[]): string {
  const active = applicableProtocols(protocols);
  if (active.length === 0) return "";
  const head = [
    "# Workspace Protocol",
    "",
    "The operating rules of this workspace. When two of them disagree, the one listed first wins:",
    "a protocol for a narrower folder before one for a wider scope, then the higher priority.",
    "What the user asks for in the conversation comes before all of them.",
    "",
  ];
  const sections = active.map((p) => {
    const where = p.scope === WORKSPACE_SCOPE ? "the whole workspace" : `notes under ${p.scope}`;
    const meta = `type: ${p.type} · scope: ${where} · priority: ${p.priority}`;
    const desc = p.description ? `\n\n${p.description}` : "";
    return `## ${p.name}\n\n_${meta}_${desc}\n\n${p.content.trim()}`;
  });
  return `${head.join("\n")}\n${sections.join("\n\n")}\n`;
}
