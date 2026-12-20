// Read and write one key of a note's leading YAML frontmatter, leaving every
// other line of it exactly as it was.
//
// There are two frontmatter modules next to this one and neither does this job.
// `frontmatter.ts` parses the whole block into fields and writes it back, which
// means it refuses any block it cannot round-trip (nested maps, block scalars,
// comments) — correct for the Properties editor, wrong for "set the colour and
// touch nothing else". `note-icon.ts` does exactly this, for exactly one key.
// This is that, for any key.
//
// It never reformats. A block it does not understand keeps its own lines; only
// the one key's line is replaced, added or removed.

const FRONTMATTER_RE = /^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/;

/** Matches `key:` at the start of a line, case-insensitively, unindented. */
function keyLineRe(key: string): RegExp {
  return new RegExp(`^${escapeKey(key)}:[ \\t]*(.*)$`, "im");
}

function escapeKey(key: string): string {
  return key.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function stripQuotes(s: string): string {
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

/** A key's value, or null when the note has no frontmatter or no such key. */
export function readFrontmatterKey(raw: string, key: string): string | null {
  const fm = FRONTMATTER_RE.exec(raw);
  if (!fm) return null;
  const line = keyLineRe(key).exec(fm[1]);
  if (!line) return null;
  const value = stripQuotes(line[1]);
  return value === "" ? null : value;
}

/**
 * Returns `raw` with `key` set to `value`, or removed when `value` is null.
 *
 * Creates a frontmatter block if the note has none, and drops the block
 * entirely if removing the key would leave it empty. Line endings follow the
 * note's own.
 */
export function setFrontmatterKey(
  raw: string,
  key: string,
  value: string | null,
): string {
  const eol = raw.includes("\r\n") ? "\r\n" : "\n";
  const fm = FRONTMATTER_RE.exec(raw);
  const re = keyLineRe(key);

  if (!fm) {
    if (value === null) return raw;
    return `---${eol}${key}: ${value}${eol}---${eol}${raw}`;
  }

  const inner = fm[1];
  const rest = raw.slice(fm[0].length);
  const lines = inner.split(/\r?\n/);
  const at = lines.findIndex((l) => re.test(l));

  if (value === null) {
    if (at < 0) return raw;
    // A block list under the key goes with it: its indented `- ` items belong
    // to the key being removed, not to the one after it.
    let end = at + 1;
    while (end < lines.length && /^[ \t]+-[ \t]+/.test(lines[end])) end += 1;
    const kept = [...lines.slice(0, at), ...lines.slice(end)];
    if (kept.length === 0 || kept.every((l) => l.trim() === "")) return rest;
    return `---${eol}${kept.join(eol)}${eol}---${eol}${rest}`;
  }

  if (at < 0) {
    lines.push(`${key}: ${value}`);
  } else {
    lines[at] = `${key}: ${value}`;
    // Replacing a key that carried a block list drops the list with it.
    let end = at + 1;
    while (end < lines.length && /^[ \t]+-[ \t]+/.test(lines[end])) end += 1;
    lines.splice(at + 1, end - (at + 1));
  }
  return `---${eol}${lines.join(eol)}${eol}---${eol}${rest}`;
}
