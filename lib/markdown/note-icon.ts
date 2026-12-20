// Note icon from YAML frontmatter (`icon: 📝`), shown beside the inline title
// like a Notion page icon. Parsed with a tiny regex instead of a YAML library
// so the live editor draft can be re-scanned on every keystroke for free.

const FRONTMATTER_RE = /^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/;
const ICON_LINE_RE = /^icon:[ \t]*(.*)[ \t]*$/m;

/**
 * The fixed set of page icons offered by the inline picker — an enum of common
 * note/page glyphs. Kept intentionally small and curated (rather than a free
 * emoji field) so picking one is a single tap. Editing the frontmatter by hand
 * still accepts any value; the picker just surfaces these.
 */
export const NOTE_ICONS = [
  "📝",
  "📄",
  "✅",
  "📌",
  "⭐",
  "💡",
  "🔥",
  "🚀",
  "📚",
  "🗂️",
  "🎯",
  "⚠️",
  "❓",
  "🐛",
  "💬",
  "🔖",
] as const;

export type NoteIcon = (typeof NOTE_ICONS)[number];

/**
 * The `icon` value from a note's leading YAML frontmatter, or null when the
 * note has no frontmatter / no icon. Surrounding quotes are stripped so
 * `icon: "📝"` and `icon: 📝` both work.
 */
export function noteIcon(raw: string): string | null {
  const fm = FRONTMATTER_RE.exec(raw);
  if (!fm) return null;
  const line = ICON_LINE_RE.exec(fm[1]);
  if (!line) return null;
  let value = line[1].trim();
  if (
    value.length >= 2 &&
    ((value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'")))
  ) {
    value = value.slice(1, -1).trim();
  }
  return value === "" ? null : value;
}

/**
 * Returns `raw` with its frontmatter `icon:` set to `icon` (or removed when
 * `icon` is null). Upserts the key in an existing frontmatter block, creates a
 * block when the note has none, and drops the whole block if removing the icon
 * would leave it empty. Line endings follow the note's existing style.
 */
export function setNoteIcon(raw: string, icon: string | null): string {
  const eol = raw.includes("\r\n") ? "\r\n" : "\n";
  const fm = FRONTMATTER_RE.exec(raw);

  if (fm) {
    const inner = fm[1];
    const rest = raw.slice(fm[0].length);
    const hasIcon = ICON_LINE_RE.test(inner);

    if (icon === null) {
      if (!hasIcon) return raw;
      // Drop the icon line; if that empties the block, drop the block too.
      const lines = inner.split(/\r?\n/).filter((l) => !/^icon:[ \t]*/.test(l));
      if (lines.length === 0) return rest;
      const block = `---${eol}${lines.join(eol)}${eol}---${eol}`;
      return block + rest;
    }

    const line = `icon: ${icon}`;
    const nextInner = hasIcon
      ? inner.replace(ICON_LINE_RE, line)
      : `${line}${eol}${inner}`;
    return `---${eol}${nextInner}${eol}---${eol}${rest}`;
  }

  if (icon === null) return raw;
  // No frontmatter yet — prepend a fresh block, keeping a blank line before the
  // body so the note text isn't glued to the closing fence.
  const body = raw.startsWith(eol) ? raw : `${eol}${raw}`;
  return `---${eol}icon: ${icon}${eol}---${eol}${body}`;
}
