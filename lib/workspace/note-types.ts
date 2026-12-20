// Kinds of note (#892): a note's frontmatter `type` — 人物, 会議, 本, or
// whatever a workspace uses — groups it with the other notes of that kind.
//
//   ---
//   type: 本
//   author: 村上春樹
//   status: 読書中
//   ---
//
// Nothing has to be declared first. The kinds are the `type` values the notes
// already have; each kind's columns are the frontmatter keys its notes use most;
// and a template in the template folder whose own `type` is that kind is what a
// new note of the kind starts from.

import { parseFrontmatter } from "@/lib/markdown/frontmatter";
import { isTemplatePath } from "@/lib/workspace/templates";

export type TypedNote = {
  path: string;
  /** Frontmatter fields, as text: a list is joined with ", ". */
  fields: Record<string, string>;
};

export type NoteType = {
  name: string;
  notes: TypedNote[];
  /** The keys to show as columns: the most used first, `type` itself left out. */
  columns: string[];
  /** The folder most of its notes are in, where a new one goes. "" for the root. */
  folder: string;
  /** A template whose `type` is this kind, if the workspace has one. */
  template: string | null;
};

const MAX_COLUMNS = 6;
// Keys that are about the note itself rather than its kind.
const NOT_COLUMNS = new Set(["type", "aliases", "alias", "cssclass", "cssclasses"]);

function fieldsOf(content: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const f of parseFrontmatter(content).fields) {
    out[f.key] = f.kind === "list" ? f.items.join(", ") : f.value;
  }
  return out;
}

function dirOf(path: string): string {
  const i = path.lastIndexOf("/");
  return i === -1 ? "" : path.slice(0, i);
}

/** Every kind of note in the workspace, the largest first. */
export function noteTypes(notes: readonly { path: string; content: string }[]): NoteType[] {
  const byType = new Map<string, TypedNote[]>();
  const templates = new Map<string, string>();
  for (const n of notes) {
    if (!n.path.toLowerCase().endsWith(".md")) continue;
    const fields = fieldsOf(n.content);
    const type = fields.type?.trim();
    if (!type) continue;
    if (isTemplatePath(n.path)) {
      if (!templates.has(type)) templates.set(type, n.path);
      continue;
    }
    // A dot-folder (the config folder, an archive) is not where notes live.
    if (n.path.split("/").some((seg) => seg.startsWith("."))) continue;
    const list = byType.get(type) ?? [];
    list.push({ path: n.path, fields });
    byType.set(type, list);
  }
  // A kind that so far has only its template still shows, empty, so a first
  // note of it can be made from here.
  for (const type of templates.keys()) if (!byType.has(type)) byType.set(type, []);

  const out: NoteType[] = [];
  for (const [name, list] of byType) {
    const counts = new Map<string, number>();
    const folders = new Map<string, number>();
    for (const n of list) {
      for (const key of Object.keys(n.fields)) {
        if (!NOT_COLUMNS.has(key.toLowerCase())) counts.set(key, (counts.get(key) ?? 0) + 1);
      }
      folders.set(dirOf(n.path), (folders.get(dirOf(n.path)) ?? 0) + 1);
    }
    const columns = [...counts.entries()]
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
      .slice(0, MAX_COLUMNS)
      .map(([k]) => k);
    const folder = [...folders.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0]?.[0] ?? "";
    list.sort((a, b) => a.path.localeCompare(b.path));
    out.push({ name, notes: list, columns, folder, template: templates.get(name) ?? null });
  }
  return out.sort((a, b) => b.notes.length - a.notes.length || a.name.localeCompare(b.name));
}

/** The text a new note of `type` starts from when there is no template for it. */
export function typeSeed(type: string): string {
  const safe = /[:#\n"']/.test(type) ? JSON.stringify(type) : type;
  return `---\ntype: ${safe}\n---\n\n`;
}

/** A `type` value from a link's query, or null when it is not one. */
export function typeFromQuery(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const t = value.trim();
  return t && t.length <= 60 && !/[\n\r]/.test(t) ? t : null;
}
