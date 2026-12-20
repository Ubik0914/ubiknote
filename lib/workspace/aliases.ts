// Other names a note answers to: the `aliases` in its frontmatter.
//
//   ---
//   aliases: [JS, ECMAScript]
//   ---
//
// makes `[[JS]]` a link to this note, the way Obsidian reads it. The note's
// file name stays its name; an alias is only another way to reach it.
//
// Resolving a link knows nothing but the list of paths
// (lib/workspace/resolve.ts), and most callers have only that. So the aliases
// travel with the list: whoever has the notes' text builds the map once and
// attaches it to the path list it resolves against (registerAliases in
// resolve.ts), and every resolution against that list then sees them.

const FRONTMATTER_RE = /^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/;
const KEY_RE = /^(aliases|alias)\s*:\s*(.*)$/i;
const ITEM_RE = /^\s+-\s+(.*)$/;

function clean(value: string): string {
  let v = value.trim();
  if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) {
    v = v.slice(1, -1).trim();
  }
  return v;
}

/** The aliases a note declares, in the order written, without duplicates. */
export function noteAliases(content: string): string[] {
  const m = FRONTMATTER_RE.exec(content);
  if (!m) return [];
  const lines = m[1].split(/\r?\n/);
  const out: string[] = [];
  const add = (v: string) => {
    const a = clean(v);
    if (a && !out.some((x) => x.toLowerCase() === a.toLowerCase())) out.push(a);
  };
  for (let i = 0; i < lines.length; i++) {
    const key = KEY_RE.exec(lines[i]);
    if (!key) continue;
    const value = key[2].trim();
    if (value === "") {
      for (let j = i + 1; j < lines.length; j++) {
        const item = ITEM_RE.exec(lines[j]);
        if (!item) break;
        add(item[1]);
      }
    } else if (value.startsWith("[") && value.endsWith("]")) {
      for (const part of value.slice(1, -1).split(",")) add(part);
    } else {
      add(value);
    }
  }
  return out;
}

/**
 * Lower-cased alias → the note that declares it, over a workspace's notes.
 * The first note to claim an alias keeps it, and an alias that is already
 * some note's own name is left to that note: a file named `JS.md` is what
 * `[[JS]]` means, whatever another note calls itself.
 */
export function aliasMap(notes: readonly { path: string; content: string }[]): Map<string, string> {
  const names = new Set(
    notes.map((n) => n.path.slice(n.path.lastIndexOf("/") + 1).replace(/\.md$/i, "").toLowerCase()),
  );
  const map = new Map<string, string>();
  for (const note of notes) {
    for (const alias of noteAliases(note.content)) {
      const key = alias.toLowerCase();
      if (names.has(key) || map.has(key)) continue;
      map.set(key, note.path);
    }
  }
  return map;
}

/** Path → its aliases, for showing them (link suggestions). */
export function aliasesByPath(notes: readonly { path: string; content: string }[]): Map<string, string[]> {
  const out = new Map<string, string[]>();
  for (const note of notes) {
    const list = noteAliases(note.content);
    if (list.length > 0) out.set(note.path, list);
  }
  return out;
}
