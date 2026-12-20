// Unlinked mentions: places a note's name (or one of its aliases) is written
// in another note without being a link to it — Obsidian's "Unlinked
// mentions", under the backlinks.
//
// Each mention can be turned into a link where it stands. linkMention does
// that to one line of the source, and refuses when the line no longer says
// what it said when it was listed, so a stale list can never rewrite a line
// that has changed since.

/** One place a name is written but not linked. */
export type Mention = {
  /** The note it is written in. */
  from: string;
  /** 1-based line number. */
  line: number;
  /** The line, trimmed and cut to a readable length. */
  text: string;
  /** The name as written there (case kept), and where it is on the raw line. */
  match: string;
  index: number;
};

const MAX_LINE_CHARS = 240;
/** A name shorter than this is too likely to be an ordinary word. */
const MIN_NAME = 3;

const FENCE_RE = /^ {0,3}(`{3,}|~{3,})/;
const FRONTMATTER_RE = /^---\r?\n[\s\S]*?\r?\n---(?:\r?\n|$)/;

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * Where on `line` the name stands free: not inside a `[[link]]`, a Markdown
 * link, inline code or a URL, and not part of a longer word. Word edges are
 * judged for Latin letters and digits only, since Japanese has no spaces and
 * any position may be a word boundary there.
 */
function freeOccurrences(line: string, names: readonly string[]): { index: number; match: string }[] {
  const blocked: [number, number][] = [];
  const block = (re: RegExp) => {
    for (const m of line.matchAll(re)) blocked.push([m.index ?? 0, (m.index ?? 0) + m[0].length]);
  };
  block(/!?\[\[[^\]]*\]\]/g);
  block(/!?\[[^\]]*\]\([^)]*\)/g);
  block(/`[^`]*`/g);
  block(/\bhttps?:\/\/\S+/g);
  const isBlocked = (a: number, b: number) => blocked.some(([s, e]) => a < e && b > s);

  const out: { index: number; match: string }[] = [];
  for (const name of names) {
    const re = new RegExp(escapeRegExp(name), "gi");
    for (const m of line.matchAll(re)) {
      const start = m.index ?? 0;
      const end = start + m[0].length;
      const before = line[start - 1] ?? "";
      const after = line[end] ?? "";
      if (/[A-Za-z0-9_]/.test(before) && /[A-Za-z0-9_]/.test(name[0])) continue;
      if (/[A-Za-z0-9_]/.test(after) && /[A-Za-z0-9_]/.test(name[name.length - 1])) continue;
      if (isBlocked(start, end)) continue;
      out.push({ index: start, match: m[0] });
    }
  }
  return out.sort((a, b) => a.index - b.index);
}

/**
 * The unlinked mentions of `names` in one note. One per line (the first),
 * outside frontmatter and code blocks.
 */
export function mentionsIn(from: string, content: string, names: readonly string[]): Mention[] {
  const usable = names.filter((n) => n.trim().length >= MIN_NAME);
  if (usable.length === 0) return [];
  const lower = content.toLowerCase();
  if (!usable.some((n) => lower.includes(n.toLowerCase()))) return [];

  const fm = FRONTMATTER_RE.exec(content);
  const skipTo = fm ? fm[0].split("\n").length - (fm[0].endsWith("\n") ? 1 : 0) : 0;
  const lines = content.split("\n");
  const found: Mention[] = [];
  let fence: string | null = null;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const f = FENCE_RE.exec(line);
    if (f) {
      if (fence === null) fence = f[1][0];
      else if (f[1][0] === fence) fence = null;
      continue;
    }
    if (fence !== null || i < skipTo) continue;
    const [first] = freeOccurrences(line, usable);
    if (!first) continue;
    const text = line.trim();
    found.push({
      from,
      line: i + 1,
      text: text.length > MAX_LINE_CHARS ? `${text.slice(0, MAX_LINE_CHARS)}…` : text,
      match: first.match,
      index: first.index,
    });
  }
  return found;
}

/**
 * `content` with the mention turned into a link to `targetName`: `[[Name]]`
 * when written exactly as the name, else `[[Name|as written]]`. Null when the
 * line no longer has a free mention at that spot.
 */
export function linkMention(
  content: string,
  mention: Pick<Mention, "line" | "index" | "match">,
  targetName: string,
): string | null {
  const lines = content.split("\n");
  const at = mention.line - 1;
  if (at < 0 || at >= lines.length) return null;
  const line = lines[at];
  const free = freeOccurrences(line, [mention.match]);
  if (!free.some((o) => o.index === mention.index && o.match === mention.match)) return null;
  const link = mention.match === targetName ? `[[${targetName}]]` : `[[${targetName}|${mention.match}]]`;
  lines[at] = line.slice(0, mention.index) + link + line.slice(mention.index + mention.match.length);
  return lines.join("\n");
}
