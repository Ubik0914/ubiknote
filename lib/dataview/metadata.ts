// Dataview, part one: what a note says about itself.
//
// A note is the record. Everything here is read from its Markdown and nothing
// is written back: the frontmatter block, `key:: value` inline fields, tags and
// task lines. The result — a `Page` — is derived data, rebuilt from the text
// whenever the text changes, so there is no separate store to fall out of step
// with the notes.
//
// Nothing in a note is trusted as code. The frontmatter goes through js-yaml's
// core schema (strings, numbers, booleans, null, lists, maps: no custom tags,
// no functions), and a block it cannot read leaves the page with no
// frontmatter fields rather than taking the view down.

import { CORE_SCHEMA, load } from "js-yaml";

import { extractTags } from "@/lib/workspace/tags";
import { parseTasks } from "@/lib/workspace/tasks";

/** A date, kept with the text it was written as. */
export type DateValue = { kind: "date"; ms: number; text: string };
/** A link to a note, by its path. */
export type LinkValue = { kind: "link"; path: string; display: string };

export type Value =
  | string
  | number
  | boolean
  | null
  | DateValue
  | LinkValue
  | Value[]
  | { [key: string]: Value };

export type PageTask = {
  text: string;
  completed: boolean;
  /** 1-based line in the note. */
  line: number;
  path: string;
};

export type Page = {
  path: string;
  /** Every field, frontmatter and inline, by its key as written. */
  fields: Record<string, Value>;
  /** The same fields, by a normalised key (see `fieldKey`). */
  lookup: Map<string, Value>;
  /** Built-in `file.*` fields. */
  file: Record<string, Value>;
  tasks: PageTask[];
  /** The frontmatter could not be read; its fields are missing. */
  frontmatterError?: string;
};

const FRONTMATTER_RE = /^---\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$)/;
/** A line of YAML that is neither blank nor a comment. */
const YAML_CONTENT_RE = /^[ \t]*[^\s#]/m;
const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2}))?)?$/;
const NUMBER_RE = /^-?\d+(?:\.\d+)?$/;
// `key:: value` on a line of its own (optionally a list item), or bracketed
// inline `[key:: value]` / `(key:: value)` anywhere in a line.
const LINE_FIELD_RE = /^\s*(?:[-*+]\s+)?([\p{L}\p{N}_][\p{L}\p{N}_ -]*?)::\s*(.*)$/u;
const INLINE_FIELD_RE = /[[(]([\p{L}\p{N}_][\p{L}\p{N}_ -]*?)::\s*([^\])]*)[\])]/gu;
const FENCE_RE = /^\s*(```|~~~)/;
const WIKI_RE = /^\[\[([^\]|#]+)(?:#[^\]|]*)?(?:\|([^\]]+))?\]\]$/;

/**
 * The key a field is looked up by: lower case, spaces and underscores as
 * hyphens. `Due Date`, `due_date` and `due-date` are the same field to a query,
 * which is what someone writing one expects.
 */
export function fieldKey(key: string): string {
  return key.trim().toLowerCase().replace(/[\s_]+/g, "-");
}

/** A date from text, or null. Months and days are checked, not just shaped. */
export function parseDate(text: string): DateValue | null {
  const m = DATE_RE.exec(text.trim());
  if (!m) return null;
  const [, y, mo, d, h = "0", mi = "0", s = "0"] = m;
  const ms = Date.UTC(+y, +mo - 1, +d, +h, +mi, +s);
  const back = new Date(ms);
  if (back.getUTCMonth() !== +mo - 1 || back.getUTCDate() !== +d) return null;
  return { kind: "date", ms, text: text.trim() };
}

/** A note path from a `[[wiki link]]`, as written (resolution is the view's). */
function linkFrom(text: string): LinkValue | null {
  const m = WIKI_RE.exec(text.trim());
  if (!m) return null;
  return { kind: "link", path: m[1].trim(), display: (m[2] ?? m[1]).trim() };
}

/** Text as a typed value: number, boolean, date, link, or the text itself. */
export function literalValue(raw: string): Value {
  const text = raw.trim();
  if (text === "") return null;
  if (NUMBER_RE.test(text)) return Number(text);
  if (/^true$/i.test(text)) return true;
  if (/^false$/i.test(text)) return false;
  return parseDate(text) ?? linkFrom(text) ?? text;
}

/** A value from YAML, with dates and links read out of its strings. */
function fromYaml(v: unknown, depth = 0): Value {
  if (depth > 8) return null;
  if (v === null || v === undefined) return null;
  if (typeof v === "number") return Number.isFinite(v) ? v : null;
  if (typeof v === "boolean") return v;
  if (typeof v === "string") return parseDate(v) ?? linkFrom(v) ?? v;
  if (Array.isArray(v)) {
    // `[[Note]]` in a YAML flow list parses as a nested list; read it back.
    if (v.length === 1 && Array.isArray(v[0]) && v[0].length === 1 && typeof v[0][0] === "string") {
      return linkFrom(`[[${v[0][0]}]]`) ?? v[0][0];
    }
    return v.map((x) => fromYaml(x, depth + 1));
  }
  if (typeof v === "object") {
    const out: { [key: string]: Value } = {};
    for (const [k, x] of Object.entries(v as Record<string, unknown>)) out[k] = fromYaml(x, depth + 1);
    return out;
  }
  return String(v);
}

function readFrontmatter(content: string): { fields: Record<string, Value>; error?: string; bodyStart: number } {
  const m = FRONTMATTER_RE.exec(content);
  if (!m) return { fields: {}, bodyStart: 0 };
  // js-yaml 5 throws on a block with nothing in it; that is no fields, not an error.
  if (!YAML_CONTENT_RE.test(m[1])) return { fields: {}, bodyStart: m[0].length };
  try {
    const data = load(m[1], { schema: CORE_SCHEMA });
    if (data === null || data === undefined) return { fields: {}, bodyStart: m[0].length };
    if (typeof data !== "object" || Array.isArray(data)) {
      return { fields: {}, error: "Frontmatter is not a set of key: value fields", bodyStart: m[0].length };
    }
    const fields: Record<string, Value> = {};
    for (const [k, v] of Object.entries(data as Record<string, unknown>)) fields[k] = fromYaml(v);
    return { fields, bodyStart: m[0].length };
  } catch (e) {
    const message = e instanceof Error ? e.message.split("\n")[0] : "Unreadable frontmatter";
    return { fields: {}, error: message, bodyStart: m[0].length };
  }
}

/** Inline `key:: value` fields in the body, outside code fences. */
function readInlineFields(body: string): Record<string, Value> {
  const out: Record<string, Value> = {};
  let fenced = false;
  for (const line of body.split("\n")) {
    if (FENCE_RE.test(line)) {
      fenced = !fenced;
      continue;
    }
    if (fenced) continue;
    let matched = false;
    for (const m of line.matchAll(INLINE_FIELD_RE)) {
      matched = true;
      const key = m[1].trim();
      if (!(key in out)) out[key] = literalValue(m[2]);
    }
    if (matched) continue;
    const m = LINE_FIELD_RE.exec(line);
    if (m) {
      const key = m[1].trim();
      if (!(key in out)) out[key] = literalValue(m[2]);
    }
  }
  return out;
}

function baseName(path: string): string {
  const name = path.split("/").pop() ?? path;
  return name.replace(/\.(md|markdown)$/i, "");
}

/** Every task line in the note, outside code fences. */
function readTasks(path: string, content: string): PageTask[] {
  const fencedLines = new Set<number>();
  let fenced = false;
  content.split("\n").forEach((line, i) => {
    if (FENCE_RE.test(line)) {
      fenced = !fenced;
      fencedLines.add(i + 1);
      return;
    }
    if (fenced) fencedLines.add(i + 1);
  });
  return parseTasks(path, content)
    .filter((t) => !fencedLines.has(t.line))
    .map((t) => ({ text: t.text, completed: t.checked, line: t.line, path }));
}

/**
 * Read one note into a page. Never throws: whatever cannot be read is left
 * out, and a frontmatter block that cannot be parsed says so on the page.
 */
export function parsePage(path: string, content: string, updatedAt?: number): Page {
  const fm = readFrontmatter(content);
  const inline = readInlineFields(content.slice(fm.bodyStart));
  // The frontmatter wins over an inline field of the same name: it is the
  // note's declared metadata, the inline one a mention in the text.
  const fields: Record<string, Value> = { ...inline, ...fm.fields };
  const lookup = new Map<string, Value>();
  for (const [k, v] of Object.entries(fields)) {
    const key = fieldKey(k);
    if (!lookup.has(key)) lookup.set(key, v);
  }
  const tags = extractTags(content).map((t) => `#${t}`);
  const tasks = readTasks(path, content);
  const name = baseName(path);
  const slash = path.lastIndexOf("/");
  const file: Record<string, Value> = {
    name,
    path,
    folder: slash >= 0 ? path.slice(0, slash) : "",
    ext: (path.split(".").pop() ?? "").toLowerCase(),
    link: { kind: "link", path, display: name },
    tags,
    size: content.length,
    day: parseDate(name.slice(0, 10)) ?? null,
    tasks: tasks.map((t) => t.text),
    mtime: updatedAt ? { kind: "date", ms: updatedAt, text: new Date(updatedAt).toISOString() } : null,
  };
  return { path, fields, lookup, file, tasks, frontmatterError: fm.error };
}

// ── the index ───────────────────────────────────────────────────────────────
//
// Pages are rebuilt only for notes whose text changed. Each workspace's notes
// arrive as a fresh list whenever any one of them changes (a save, a refresh,
// another device's edit), and re-reading four hundred notes for one edit is
// the full recompute this is here to avoid. The cache is keyed by path and
// checked against the text itself, so it can never answer for a note with
// content it did not read — it is derived, and dropping it costs one re-read.

const cache = new Map<string, { content: string; updatedAt?: number; page: Page }>();

export type IndexNote = { path: string; content: string; updatedAt?: number };

/** The pages for a set of notes, reusing every page whose note is unchanged. */
export function pagesFor(workspace: string, notes: readonly IndexNote[]): Page[] {
  const out: Page[] = [];
  const live = new Set<string>();
  for (const n of notes) {
    if (!/\.(md|markdown)$/i.test(n.path)) continue;
    const key = `${workspace}\u0000${n.path}`;
    live.add(key);
    const hit = cache.get(key);
    if (hit && hit.content === n.content && hit.updatedAt === n.updatedAt) {
      out.push(hit.page);
      continue;
    }
    const page = parsePage(n.path, n.content, n.updatedAt);
    cache.set(key, { content: n.content, updatedAt: n.updatedAt, page });
    out.push(page);
  }
  // A deleted or moved note's page goes with it.
  const prefix = `${workspace}\u0000`;
  for (const key of cache.keys()) {
    if (key.startsWith(prefix) && !live.has(key)) cache.delete(key);
  }
  return out;
}
