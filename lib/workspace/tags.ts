// Tag extraction for workspace-wide tag search. A note's tags come from two places,
// Obsidian-style:
//   • frontmatter `tags:` (or `tag:`) — a scalar, a comma list, a flow list
//     `[a, b]`, or a YAML block list.
//   • inline `#hashtags` in the body.
// Tags are compared case-insensitively but kept in their original casing for
// display.

const FRONTMATTER_RE = /^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/;
const TAGS_KEY_RE = /^tags?:[ \t]*(.*)$/;
const BLOCK_ITEM_RE = /^[ \t]+-[ \t]+(.*)$/;
// An inline hashtag: `#` at a word boundary, starting with a letter/underscore,
// then letters, digits, `_`, `-`, or `/` (nested tags). Excludes bare `#123`.
const INLINE_TAG_RE = /(?:^|[^\p{L}\p{N}_/#])#([\p{L}_][\p{L}\p{N}_/-]*)/gu;

function unquote(s: string): string {
  const t = s.trim();
  if (
    t.length >= 2 &&
    ((t.startsWith('"') && t.endsWith('"')) ||
      (t.startsWith("'") && t.endsWith("'")))
  ) {
    return t.slice(1, -1).trim();
  }
  return t;
}

function normalizeTag(raw: string): string {
  return unquote(raw).replace(/^#/, "").trim();
}

function tagsFromFrontmatter(block: string): string[] {
  const lines = block.split(/\r?\n/);
  const out: string[] = [];
  for (let i = 0; i < lines.length; i += 1) {
    const m = TAGS_KEY_RE.exec(lines[i]);
    if (!m) continue;
    const value = m[1].trim();
    if (value !== "") {
      const inner =
        value.startsWith("[") && value.endsWith("]")
          ? value.slice(1, -1)
          : value;
      for (const part of inner.split(",")) {
        const tag = normalizeTag(part);
        if (tag) out.push(tag);
      }
    } else {
      // Block list on the following indented `- ` lines.
      for (let j = i + 1; j < lines.length; j += 1) {
        const item = BLOCK_ITEM_RE.exec(lines[j]);
        if (!item) break;
        const tag = normalizeTag(item[1]);
        if (tag) out.push(tag);
      }
    }
  }
  return out;
}

/**
 * Every tag in a note, from frontmatter and inline `#hashtags`, de-duplicated
 * case-insensitively (first-seen casing wins) and returned in encounter order.
 */
export function extractTags(content: string): string[] {
  const seen = new Map<string, string>(); // lower-case key -> display casing
  const add = (tag: string) => {
    const key = tag.toLowerCase();
    if (key && !seen.has(key)) seen.set(key, tag);
  };

  const fm = FRONTMATTER_RE.exec(content);
  if (fm) for (const tag of tagsFromFrontmatter(fm[1])) add(tag);

  const body = fm ? content.slice(fm[0].length) : content;
  for (const m of body.matchAll(INLINE_TAG_RE)) add(m[1]);

  return [...seen.values()];
}

export type TagCount = { tag: string; count: number };

/**
 * Tallies tags across documents, sorted by descending count then name. `count`
 * is the number of notes carrying the tag (not total occurrences).
 */
export function collectTagCounts(
  documents: { content: string }[],
): TagCount[] {
  const counts = new Map<string, { tag: string; count: number }>();
  for (const doc of documents) {
    for (const tag of extractTags(doc.content)) {
      const key = tag.toLowerCase();
      const entry = counts.get(key);
      if (entry) entry.count += 1;
      else counts.set(key, { tag, count: 1 });
    }
  }
  return [...counts.values()].sort(
    (a, b) => b.count - a.count || a.tag.localeCompare(b.tag),
  );
}

/**
 * Whether a note carries a tag matching `term` (case-insensitive substring). An
 * empty term matches any note that has at least one tag.
 */
export function noteMatchesTag(content: string, term: string): boolean {
  const tags = extractTags(content);
  const t = term.trim().toLowerCase();
  if (t === "") return tags.length > 0;
  return tags.some((tag) => tag.toLowerCase().includes(t));
}
