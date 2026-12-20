// A note's colour, from YAML frontmatter (`color: yellow`), used as the card's
// ground on the notes board — Google Keep's one piece of per-note styling.
//
// Parsed with the same tiny regex as note-icon.ts rather than a YAML library,
// for the same reason: the board re-reads every note's frontmatter whenever the
// index changes, and this has to cost nothing at eight hundred notes.
//
// Deliberately a fixed set of names rather than any CSS colour. Two reasons,
// and the second is the one that matters:
//
//   - A value out of a note's frontmatter would otherwise reach a `style`
//     attribute, and a curated list cannot carry anything but a colour.
//   - A colour has to work in both themes. A pale yellow card is right in
//     light and unreadable in dark, so each name here is a *pair* — the light
//     tint and its dark counterpart, both set in globals.css. Nothing can
//     derive that pair from an arbitrary hex, so an arbitrary hex would be a
//     colour that only works half the time.
//
// An unrecognised value is simply ignored, so a note written for some other
// tool's `color:` key renders as an ordinary card rather than a broken one.

const FRONTMATTER_RE = /^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/;
const COLOR_LINE_RE = /^colou?r:[ \t]*(.*?)[ \t]*$/m;

/**
 * The colours a note may name. Chosen to stay legible as a card ground under
 * ordinary body text in both themes, and kept short enough to pick from
 * without thinking — the same bargain NOTE_ICONS makes.
 */
export const NOTE_COLORS = [
  "red",
  "orange",
  "yellow",
  "green",
  "teal",
  "blue",
  "purple",
  "pink",
  "brown",
  "gray",
] as const;

export type NoteColor = (typeof NOTE_COLORS)[number];

/** Spellings that mean one of the colours above. */
const ALIASES: Record<string, NoteColor> = {
  grey: "gray",
  cyan: "teal",
  violet: "purple",
  magenta: "pink",
  amber: "orange",
};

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

/**
 * The note's colour, or null when it has none or names one we don't know.
 * `color:` and `colour:` both work, case-insensitively.
 */
export function noteColor(raw: string): NoteColor | null {
  const fm = FRONTMATTER_RE.exec(raw);
  if (!fm) return null;
  const line = COLOR_LINE_RE.exec(fm[1]);
  if (!line) return null;
  const value = stripQuotes(line[1]).toLowerCase();
  if (value === "") return null;
  if ((NOTE_COLORS as readonly string[]).includes(value)) return value as NoteColor;
  return ALIASES[value] ?? null;
}

/** The class that paints a card in this colour (see globals.css). */
export function noteColorClass(color: NoteColor | null): string | null {
  return color ? `wsd-note-tint wsd-note-tint-${color}` : null;
}
