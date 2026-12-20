// Dataview, part three: running a query.
//
// Pages in, rows out. FROM picks the notes; then WHERE, SORT, GROUP BY and
// LIMIT run in the order the query writes them, each on what the one before
// left. Every value comes from the pages (see metadata.ts) or from the query's
// own literals; the only operations are the comparisons and the short list of
// functions the language names. Nothing a note contains is ever run.

import {
  type DateValue,
  type LinkValue,
  type Page,
  type PageTask,
  type Value,
  fieldKey,
  parseDate,
} from "@/lib/dataview/metadata";
import type { Clause, Expr, Query, Source } from "@/lib/dataview/query";

export type ResultRow = {
  page: Page;
  /** Set on a TASK query's rows. */
  task?: PageTask;
  /** TABLE: one value per column. LIST: the one value, if the query asks for one. */
  cells: Value[];
};

export type ResultGroup = {
  /** The GROUP BY value; undefined when the query is not grouped. */
  key?: Value;
  rows: ResultRow[];
};

export type QueryResult = {
  type: Query["type"];
  /** Column labels, without the file column. */
  columns: string[];
  withoutId: boolean;
  grouped: boolean;
  groupLabel?: string;
  groups: ResultGroup[];
  /** Rows across every group. */
  total: number;
};

type Row = { page: Page; task?: PageTask };
type Group = { key: Value; rows: Row[] };
type Scope = { row?: Row; group?: Group; current?: Page; now: number };

// ── values ──────────────────────────────────────────────────────────────────

function isDate(v: Value | undefined): v is DateValue {
  return typeof v === "object" && v !== null && !Array.isArray(v) && (v as DateValue).kind === "date";
}
function isLink(v: Value | undefined): v is LinkValue {
  return typeof v === "object" && v !== null && !Array.isArray(v) && (v as LinkValue).kind === "link";
}

/** A link's note name: the path without folders or extension, lower case. */
function linkName(path: string): string {
  return (path.split("/").pop() ?? path).replace(/\.(md|markdown)$/i, "").toLowerCase();
}

export function truthy(v: Value | undefined): boolean {
  if (v === null || v === undefined) return false;
  if (typeof v === "boolean") return v;
  if (typeof v === "number") return v !== 0;
  if (typeof v === "string") return v.length > 0;
  if (Array.isArray(v)) return v.length > 0;
  return true;
}

/** The text a value is shown and matched as. */
export function valueText(v: Value | undefined): string {
  if (v === null || v === undefined) return "";
  if (typeof v === "string") return v;
  if (typeof v === "number" || typeof v === "boolean") return String(v);
  if (isDate(v)) return v.text;
  if (isLink(v)) return v.display;
  if (Array.isArray(v)) return v.map(valueText).join(", ");
  return JSON.stringify(v);
}

function equal(a: Value | undefined, b: Value | undefined): boolean {
  if (a === undefined) a = null;
  if (b === undefined) b = null;
  if (a === null || b === null) return a === b;
  if (isDate(a) || isDate(b)) {
    const x = isDate(a) ? a : typeof a === "string" ? parseDate(a) : null;
    const y = isDate(b) ? b : typeof b === "string" ? parseDate(b) : null;
    return !!x && !!y && x.ms === y.ms;
  }
  if (isLink(a) || isLink(b)) {
    const x = isLink(a) ? linkName(a.path) : typeof a === "string" ? linkName(a) : null;
    const y = isLink(b) ? linkName(b.path) : typeof b === "string" ? linkName(b) : null;
    return x !== null && x === y;
  }
  if (Array.isArray(a) && Array.isArray(b)) {
    return a.length === b.length && a.every((x, i) => equal(x, b[i]));
  }
  if (typeof a === "number" && typeof b === "string" && b.trim() !== "" && !Number.isNaN(Number(b))) return a === Number(b);
  if (typeof b === "number" && typeof a === "string" && a.trim() !== "" && !Number.isNaN(Number(a))) return b === Number(a);
  if (typeof a === "object" || typeof b === "object") return valueText(a) === valueText(b);
  return a === b;
}

const RANK = { number: 0, date: 1, boolean: 2, string: 3, link: 4, list: 5, object: 6 } as const;
function rankOf(v: Value): number {
  if (typeof v === "number") return RANK.number;
  if (isDate(v)) return RANK.date;
  if (typeof v === "boolean") return RANK.boolean;
  if (typeof v === "string") return RANK.string;
  if (isLink(v)) return RANK.link;
  if (Array.isArray(v)) return RANK.list;
  return RANK.object;
}

/**
 * Order two values, or null when they cannot be ordered (a comparison like
 * `>` between them is then false). Dates compare with date-like text.
 */
function order(a: Value, b: Value): number | null {
  if (typeof a === "number" && typeof b === "number") return a - b;
  if (isDate(a) || isDate(b)) {
    const x = isDate(a) ? a : typeof a === "string" ? parseDate(a) : null;
    const y = isDate(b) ? b : typeof b === "string" ? parseDate(b) : null;
    if (!x || !y) return null;
    return x.ms - y.ms;
  }
  if (typeof a === "number" && typeof b === "string" && !Number.isNaN(Number(b))) return a - Number(b);
  if (typeof b === "number" && typeof a === "string" && !Number.isNaN(Number(a))) return Number(a) - b;
  if (typeof a === "boolean" && typeof b === "boolean") return Number(a) - Number(b);
  if ((typeof a === "string" || isLink(a)) && (typeof b === "string" || isLink(b))) {
    return valueText(a).localeCompare(valueText(b), undefined, { numeric: true, sensitivity: "base" });
  }
  return null;
}

/** The order SORT puts values in: empty last, then by type, then by value. */
export function sortCompare(a: Value | undefined, b: Value | undefined): number {
  const an = a === null || a === undefined;
  const bn = b === null || b === undefined;
  if (an || bn) return an === bn ? 0 : an ? 1 : -1;
  const o = order(a, b);
  if (o !== null) return o;
  const r = rankOf(a) - rankOf(b);
  return r !== 0 ? r : valueText(a).localeCompare(valueText(b));
}

function contains(hay: Value | undefined, needle: Value | undefined, ignoreCase: boolean): boolean {
  if (hay === null || hay === undefined) return false;
  if (Array.isArray(hay)) {
    return hay.some((item) => {
      if (equal(item, needle)) return true;
      // Tags are written with or without the # in a query.
      if (typeof item === "string" && typeof needle === "string") {
        const x = ignoreCase ? item.toLowerCase() : item;
        const y = ignoreCase ? needle.toLowerCase() : needle;
        return x === y || x.replace(/^#/, "") === y.replace(/^#/, "");
      }
      return false;
    });
  }
  const text = valueText(hay);
  const sub = valueText(needle);
  return ignoreCase ? text.toLowerCase().includes(sub.toLowerCase()) : text.includes(sub);
}

// ── fields ──────────────────────────────────────────────────────────────────

function descend(v: Value | undefined, path: string[]): Value | undefined {
  let cur: Value | undefined = v;
  for (const part of path) {
    if (cur === null || cur === undefined) return null;
    if (Array.isArray(cur)) {
      const i = Number(part);
      // `list.field` reads the field off every item, as Dataview does.
      cur = Number.isInteger(i) ? cur[i] : cur.map((x) => descend(x, [part]) ?? null);
      continue;
    }
    if (typeof cur === "object" && !isDate(cur) && !isLink(cur)) {
      const obj = cur as Record<string, Value>;
      const hit = Object.keys(obj).find((k) => k === part) ?? Object.keys(obj).find((k) => fieldKey(k) === fieldKey(part));
      cur = hit === undefined ? null : obj[hit];
      continue;
    }
    return null;
  }
  return cur;
}

function pageField(page: Page, path: string[]): Value | undefined {
  const [head, ...rest] = path;
  if (head === "file") return descend(page.file as Record<string, Value>, rest);
  const exact = Object.prototype.hasOwnProperty.call(page.fields, head) ? page.fields[head] : undefined;
  const v = exact !== undefined ? exact : page.lookup.get(fieldKey(head));
  return rest.length ? descend(v ?? null, rest) : v ?? null;
}

const TASK_FIELDS: Record<string, (t: PageTask) => Value> = {
  text: (t) => t.text,
  completed: (t) => t.completed,
  checked: (t) => t.completed,
  fullycompleted: (t) => t.completed,
  line: (t) => t.line,
  status: (t) => (t.completed ? "x" : " "),
};

function resolve(path: string[], scope: Scope): Value | undefined {
  const head = path[0].toLowerCase();
  if (head === "this") return scope.current ? pageField(scope.current, path.slice(1).length ? path.slice(1) : ["file", "link"]) : null;
  if (scope.group) {
    if (head === "key") return descend(scope.group.key, path.slice(1));
    if (head === "rows") {
      const rest = path.slice(1);
      return scope.group.rows.map((r) => (rest.length ? (rowField(r, rest) ?? null) : r.page.file.link));
    }
    // Anything else reads off the group's first row.
    const first = scope.group.rows[0];
    return first ? rowField(first, path) : null;
  }
  return scope.row ? rowField(scope.row, path) : null;
}

function rowField(row: Row, path: string[]): Value | undefined {
  if (row.task && path.length === 1) {
    const get = TASK_FIELDS[path[0].toLowerCase()];
    if (get) return get(row.task);
  }
  return pageField(row.page, path);
}

// ── evaluation ──────────────────────────────────────────────────────────────

function todayAt(now: number, offsetDays: number): DateValue {
  const d = new Date(now);
  const ms = Date.UTC(d.getFullYear(), d.getMonth(), d.getDate() + offsetDays);
  return { kind: "date", ms, text: new Date(ms).toISOString().slice(0, 10) };
}

function call(name: string, args: Expr[], scope: Scope): Value {
  const v = (i: number) => evaluate(args[i], scope) ?? null;
  const need = (n: number) => {
    if (args.length < n) throw new Error(`${name}() needs ${n} value${n > 1 ? "s" : ""}`);
  };
  switch (name) {
    case "contains":
      need(2);
      return contains(v(0), v(1), false);
    case "icontains":
      need(2);
      return contains(v(0), v(1), true);
    case "startswith":
      need(2);
      return valueText(v(0)).startsWith(valueText(v(1)));
    case "endswith":
      need(2);
      return valueText(v(0)).endsWith(valueText(v(1)));
    case "lower":
      need(1);
      return valueText(v(0)).toLowerCase();
    case "upper":
      need(1);
      return valueText(v(0)).toUpperCase();
    case "length": {
      need(1);
      const x = v(0);
      if (Array.isArray(x)) return x.length;
      return x === null ? 0 : valueText(x).length;
    }
    case "default": {
      need(2);
      const x = v(0);
      return x === null || x === undefined ? v(1) : x;
    }
    case "date": {
      need(1);
      const x = v(0);
      if (isDate(x)) return x;
      const word = valueText(x).toLowerCase();
      if (word === "today" || word === "now") return todayAt(scope.now, 0);
      if (word === "yesterday") return todayAt(scope.now, -1);
      if (word === "tomorrow") return todayAt(scope.now, 1);
      return parseDate(valueText(x));
    }
    default:
      throw new Error(`There's no function "${name}"`);
  }
}

export function evaluate(e: Expr, scope: Scope): Value | undefined {
  switch (e.t) {
    case "lit":
      return e.value;
    case "field":
      return resolve(e.path, scope);
    case "not":
      return !truthy(evaluate(e.e, scope));
    case "and":
      return truthy(evaluate(e.l, scope)) && truthy(evaluate(e.r, scope));
    case "or":
      return truthy(evaluate(e.l, scope)) || truthy(evaluate(e.r, scope));
    case "call":
      return call(e.name, e.args, scope);
    case "cmp": {
      const l = evaluate(e.l, scope) ?? null;
      const r = evaluate(e.r, scope) ?? null;
      switch (e.op) {
        case "=":
          return equal(l, r);
        case "!=":
          return !equal(l, r);
        case "contains":
          return contains(l, r, false);
        default: {
          if (l === null || r === null) return false;
          const o = order(l, r);
          if (o === null) return false;
          return e.op === ">" ? o > 0 : e.op === "<" ? o < 0 : e.op === ">=" ? o >= 0 : o <= 0;
        }
      }
    }
  }
}

// ── FROM ────────────────────────────────────────────────────────────────────

function inFolder(path: string, folder: string): boolean {
  const f = folder.trim().replace(/^\/+|\/+$/g, "");
  if (f === "") return true;
  const p = path.toLowerCase();
  const fl = f.toLowerCase();
  return p.startsWith(`${fl}/`) || p === fl || p === `${fl}.md`;
}

function hasTag(page: Page, tag: string): boolean {
  const want = `#${tag}`.toLowerCase();
  const tags = (page.file.tags as string[]) ?? [];
  return tags.some((t) => {
    const x = t.toLowerCase();
    return x === want || x.startsWith(`${want}/`);
  });
}

export function matchesSource(page: Page, s: Source): boolean {
  switch (s.t) {
    case "folder":
      return inFolder(page.path, s.path);
    case "tag":
      return hasTag(page, s.tag);
    case "not":
      return !matchesSource(page, s.s);
    case "and":
      return matchesSource(page, s.l) && matchesSource(page, s.r);
    case "or":
      return matchesSource(page, s.l) || matchesSource(page, s.r);
  }
}

// ── the run ─────────────────────────────────────────────────────────────────

function groupKeyText(v: Value): string {
  if (isDate(v)) return `d:${v.ms}`;
  if (isLink(v)) return `l:${linkName(v.path)}`;
  return `${typeof v}:${valueText(v)}`;
}

/**
 * Run a parsed query over pages. Throws (with a message for the reader) only
 * for a mistake in the query itself, such as a function given too few values.
 */
export function runQuery(
  query: Query,
  pages: readonly Page[],
  opts: { currentPath?: string; now?: number } = {},
): QueryResult {
  const now = opts.now ?? Date.now();
  const current = opts.currentPath ? pages.find((p) => p.path === opts.currentPath) : undefined;

  const chosen = pages
    .filter((p) => (query.from ? matchesSource(p, query.from) : true))
    .slice()
    .sort((a, b) => a.path.localeCompare(b.path));

  let rows: Row[] =
    query.type === "TASK"
      ? chosen.flatMap((page) => page.tasks.map((task) => ({ page, task })))
      : chosen.map((page) => ({ page }));
  let groups: Group[] | null = null;
  let groupLabel: string | undefined;

  const apply = (clause: Clause) => {
    switch (clause.t) {
      case "where":
        if (groups) groups = groups.filter((group) => truthy(evaluate(clause.expr, { group, current, now })));
        else rows = rows.filter((row) => truthy(evaluate(clause.expr, { row, current, now })));
        return;
      case "sort": {
        const keyed = (scope: Scope) => clause.keys.map((k) => evaluate(k.expr, scope));
        const cmp = (x: (Value | undefined)[], y: (Value | undefined)[]) => {
          for (let i = 0; i < clause.keys.length; i++) {
            const c = sortCompare(x[i], y[i]);
            if (c !== 0) return clause.keys[i].desc ? -c : c;
          }
          return 0;
        };
        if (groups) {
          const withKeys = groups.map((group) => ({ group, k: keyed({ group, current, now }) }));
          withKeys.sort((a, b) => cmp(a.k, b.k));
          groups = withKeys.map((x) => x.group);
        } else {
          const withKeys = rows.map((row) => ({ row, k: keyed({ row, current, now }) }));
          withKeys.sort((a, b) => cmp(a.k, b.k));
          rows = withKeys.map((x) => x.row);
        }
        return;
      }
      case "group": {
        if (groups) throw new Error("GROUP BY can be used once per query");
        const byKey = new Map<string, Group>();
        for (const row of rows) {
          const key = evaluate(clause.expr, { row, current, now }) ?? null;
          const id = groupKeyText(key);
          const g = byKey.get(id);
          if (g) g.rows.push(row);
          else byKey.set(id, { key, rows: [row] });
        }
        groups = [...byKey.values()];
        groupLabel = clause.label;
        return;
      }
      case "limit":
        if (groups) groups = groups.slice(0, clause.count);
        else rows = rows.slice(0, clause.count);
        return;
    }
  };
  for (const clause of query.clauses) apply(clause);

  const toResult = (row: Row): ResultRow => ({
    page: row.page,
    task: row.task,
    cells:
      query.type === "TASK"
        ? []
        : query.fields.map((f) => evaluate(f.expr, { row, current, now }) ?? null),
  });

  const outGroups: ResultGroup[] = groups
    ? (groups as Group[]).map((g) => ({ key: g.key, rows: g.rows.map(toResult) }))
    : [{ rows: rows.map(toResult) }];

  return {
    type: query.type,
    columns: query.fields.map((f) => f.label),
    withoutId: query.withoutId,
    grouped: groups !== null,
    groupLabel,
    groups: outGroups,
    total: outGroups.reduce((n, g) => n + g.rows.length, 0),
  };
}
