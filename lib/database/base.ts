// Database views (#865): notes chosen by folder, tag or type, shown as a table,
// a board, a calendar or a gallery, with their frontmatter as the columns —
// and edited from there: a table cell or a card moved to another column
// rewrites that one note's frontmatter, as one save.
//
// A view is a ```base block in a note:
//
//   ```base
//   from: Books
//   tag: book
//   type: 本
//   view: board
//   group: status
//   columns: 未着手, 読書中, 読了
//   date: due
//   fields: author, rating
//   sort: rating desc
//   ```
//
// Every line is optional. This file is the part with no DOM: reading the block,
// choosing the notes, and laying them out.

import { parseFrontmatter } from "@/lib/markdown/frontmatter";

export const BASE_FENCES = ["base", "database"] as const;
export type BaseView = "table" | "board" | "calendar" | "gallery";
export const BASE_VIEWS: readonly BaseView[] = ["table", "board", "calendar", "gallery"];

export type BaseSpec = {
  from: string[];
  tags: string[];
  type: string | null;
  view: BaseView;
  /** The field a board's columns are, and a new card's value in it. */
  group: string;
  /** A board's columns in order; values not listed follow, then "none". */
  columns: string[];
  /** The field a calendar places notes by. */
  date: string;
  /** Columns of the table and lines of a gallery card; empty means chosen from the notes. */
  fields: string[];
  sort: { field: string; desc: boolean } | null;
  /** Lines it could not read, reported under the view. */
  problems: string[];
};

const list = (v: string) =>
  v
    .split(",")
    .map((x) => x.trim())
    .filter(Boolean);

export function parseBaseSpec(source: string): BaseSpec {
  const spec: BaseSpec = {
    from: [],
    tags: [],
    type: null,
    view: "table",
    group: "status",
    columns: [],
    date: "date",
    fields: [],
    sort: null,
    problems: [],
  };
  for (const raw of source.split("\n")) {
    const line = raw.replace(/\s+#\s.*$/, "").trim();
    if (!line || line.startsWith("#")) continue;
    const i = line.indexOf(":");
    if (i <= 0) {
      spec.problems.push(raw.trim());
      continue;
    }
    const key = line.slice(0, i).trim().toLowerCase();
    const value = line.slice(i + 1).trim();
    switch (key) {
      case "from":
      case "folder":
        spec.from = list(value).map((f) => f.replace(/^\/+|\/+$/g, ""));
        break;
      case "tag":
      case "tags":
        spec.tags = list(value).map((t) => t.replace(/^#/, "").toLowerCase());
        break;
      case "type":
        spec.type = value || null;
        break;
      case "view":
        if ((BASE_VIEWS as readonly string[]).includes(value)) spec.view = value as BaseView;
        else spec.problems.push(raw.trim());
        break;
      case "group":
        if (value) spec.group = value;
        break;
      case "columns":
        spec.columns = list(value);
        break;
      case "date":
        if (value) spec.date = value;
        break;
      case "fields":
        spec.fields = list(value);
        break;
      case "sort": {
        const [field, dir] = value.split(/\s+/);
        if (field) spec.sort = { field, desc: dir?.toLowerCase() === "desc" };
        break;
      }
      default:
        spec.problems.push(raw.trim());
    }
  }
  return spec;
}

export type BaseRow = {
  path: string;
  /** The note's name: its filename without `.md`. */
  name: string;
  fields: Record<string, string>;
  /** Its frontmatter can be rewritten safely (lib/markdown/frontmatter.ts). */
  editable: boolean;
  /** Keys holding a YAML list: shown, but edited in the note itself. */
  listKeys: string[];
  icon: string | null;
  /** The start of the body, for a gallery card. */
  excerpt: string;
};

const INLINE_TAG_RE = /(?:^|\s)#([\p{L}\p{N}_/-]+)/gu;

function tagsOf(fields: Record<string, string>, body: string): Set<string> {
  const out = new Set<string>();
  for (const t of list(fields.tags ?? fields.tag ?? "")) out.add(t.replace(/^#/, "").toLowerCase());
  for (const m of body.matchAll(INLINE_TAG_RE)) out.add(m[1].toLowerCase());
  return out;
}

function excerptOf(content: string): string {
  return content
    .replace(/^---\r?\n[\s\S]*?\r?\n---[ \t]*(?:\r?\n|$)/, "")
    .split("\n")
    .filter((l) => l.trim() && !/^\s*(```|~~~)/.test(l))
    .map((l) => l.replace(/^\s*(#{1,6}\s+|[-*+]\s+(\[.\]\s+)?|>\s*)/, "").replace(/[*_`~]|\[\[|\]\]/g, ""))
    .join(" ")
    .slice(0, 160);
}

/**
 * A value as one YAML scalar line: as typed where YAML reads it back the same,
 * double-quoted where it would not (a colon, a leading `[`, a `#` comment…).
 */
export function yamlScalar(value: string): string {
  const v = value.trim();
  if (v === "") return '""';
  if (/^[-?:,[\]{}#&*!|>'"%@`]/.test(v) || /:\s|\s#|:$/.test(v) || v !== value.replace(/\n/g, " ").trim()) {
    return JSON.stringify(v);
  }
  return v;
}

function nameOf(path: string): string {
  return path.split("/").pop()!.replace(/\.md$/i, "");
}

/** The notes a view shows, with their frontmatter as text. */
export function rowsFor(
  notes: readonly { path: string; content: string }[],
  spec: BaseSpec,
  /** The note the view is in, left out of its own view. */
  self?: string,
): BaseRow[] {
  const rows: BaseRow[] = [];
  for (const n of notes) {
    if (!/\.md$/i.test(n.path) || n.path === self) continue;
    if (n.path.split("/").some((seg) => seg.startsWith("."))) continue;
    if (spec.from.length && !spec.from.some((f) => n.path === f || n.path.startsWith(`${f}/`))) continue;
    const parsed = parseFrontmatter(n.content);
    const fields: Record<string, string> = {};
    const listKeys: string[] = [];
    for (const f of parsed.fields) {
      if (f.kind === "list") listKeys.push(f.key);
      fields[f.key] = f.kind === "list" ? f.items.join(", ") : f.value;
    }
    if (spec.type && fields.type !== spec.type) continue;
    if (spec.tags.length) {
      const body = n.content.replace(/^---[\s\S]*?\n---\n?/, "");
      const tags = tagsOf(fields, body);
      if (!spec.tags.every((t) => tags.has(t))) continue;
    }
    rows.push({
      path: n.path,
      name: nameOf(n.path),
      fields,
      editable: parsed.editable,
      listKeys,
      icon: fields.icon ?? null,
      excerpt: excerptOf(n.content),
    });
  }
  return sortRows(rows, spec.sort);
}

export function sortRows(rows: BaseRow[], sort: BaseSpec["sort"]): BaseRow[] {
  const out = [...rows];
  out.sort((a, b) => {
    if (sort) {
      const x = sort.field === "name" ? a.name : (a.fields[sort.field] ?? "");
      const y = sort.field === "name" ? b.name : (b.fields[sort.field] ?? "");
      if (!x !== !y) return x ? -1 : 1;
      const c = x.localeCompare(y, undefined, { numeric: true });
      if (c !== 0) return sort.desc ? -c : c;
    }
    return a.name.localeCompare(b.name, undefined, { numeric: true });
  });
  return out;
}

const HIDDEN_FIELDS = new Set(["icon", "color", "aliases", "alias", "cssclass", "cssclasses"]);

/** The columns to show: the block's own, or the keys its notes use most. */
export function columnsFor(rows: readonly BaseRow[], spec: BaseSpec, max = 6): string[] {
  if (spec.fields.length) return spec.fields;
  const counts = new Map<string, number>();
  for (const r of rows) {
    for (const k of Object.keys(r.fields)) {
      if (HIDDEN_FIELDS.has(k.toLowerCase()) || (spec.type && k === "type")) continue;
      counts.set(k, (counts.get(k) ?? 0) + 1);
    }
  }
  return [...counts.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, max)
    .map(([k]) => k);
}

/** "No value": the board column of cards whose group field is empty. */
export const NO_VALUE = "\u0000none";

/** A board's columns: the listed ones, then any other value in use, then "no value". */
export function boardColumns(rows: readonly BaseRow[], spec: BaseSpec): { value: string; rows: BaseRow[] }[] {
  const order = [...spec.columns];
  for (const r of rows) {
    const v = r.fields[spec.group]?.trim();
    if (v && !order.includes(v)) order.push(v);
  }
  const cols = order.map((value) => ({ value, rows: [] as BaseRow[] }));
  const none = { value: NO_VALUE, rows: [] as BaseRow[] };
  for (const r of rows) {
    const v = r.fields[spec.group]?.trim();
    (v ? cols.find((c) => c.value === v) : none)!.rows.push(r);
  }
  return none.rows.length > 0 || cols.length === 0 ? [...cols, none] : cols;
}

/** `YYYY-MM-DD` at the start of a field's value, or null. */
export function dayOf(value: string | undefined): string | null {
  const m = /^(\d{4}-\d{2}-\d{2})/.exec(value?.trim() ?? "");
  return m ? m[1] : null;
}

/** A date moved to `day`, keeping any time that followed it. */
export function moveDay(value: string | undefined, day: string): string {
  const rest = value?.trim().replace(/^\d{4}-\d{2}-\d{2}/, "") ?? "";
  return dayOf(value) ? `${day}${rest}` : day;
}

/** The weeks of a month as rows of 7 `YYYY-MM-DD` (Monday first), padded with neighbouring days. */
export function monthGrid(year: number, month: number): string[][] {
  const first = new Date(year, month, 1);
  const lead = (first.getDay() + 6) % 7;
  const start = new Date(year, month, 1 - lead);
  const weeks: string[][] = [];
  const d = new Date(start);
  do {
    const week: string[] = [];
    for (let i = 0; i < 7; i++) {
      week.push(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`);
      d.setDate(d.getDate() + 1);
    }
    weeks.push(week);
  } while (d.getMonth() === month);
  return weeks;
}
