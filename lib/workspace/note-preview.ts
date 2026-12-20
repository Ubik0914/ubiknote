// What a note looks like on a card: a heading, a few lines of its body, and
// the tags it carries.
//
// The Notes screen draws hundreds of these at once from the content the search
// index already holds, so this is deliberately a set of small regexes rather
// than a Markdown parse. It is not trying to render Markdown — it is throwing
// the syntax away so the reader sees the words, the way Google Keep shows the
// first part of a note.

import { noteColor, type NoteColor } from "@/lib/markdown/note-color";
import { noteIcon } from "@/lib/markdown/note-icon";
import { extractTags } from "@/lib/workspace/tags";

const FRONTMATTER_RE = /^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/;
const TITLE_LINE_RE = /^title:[ \t]*(.*?)[ \t]*$/m;
const FIRST_H1_RE = /^#[ \t]+(.+?)[ \t]*$/m;

/** How much body text a card is given. Anything past this is cut on a word. */
export const EXCERPT_LENGTH = 220;

export type NotePreview = {
  /** Workspace-relative path, e.g. `Folder/Note.md`. */
  path: string;
  /** Directory the note sits in; "" at the workspace root. */
  dir: string;
  /** File name with the extension dropped — the fallback heading. */
  name: string;
  /** Card heading: frontmatter `title`, else the first `# H1`, else the name. */
  title: string;
  /** The opening of the body as plain text, with the heading itself removed. */
  excerpt: string;
  /** Frontmatter `icon:`, when the note has one. */
  icon: string | null;
  /** Frontmatter `color:`, when it names one of the known note colours. */
  color: NoteColor | null;
  /** Frontmatter and inline tags, in encounter order. */
  tags: string[];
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

/** The note's body: everything after the leading frontmatter block. */
export function noteBody(raw: string): string {
  const m = FRONTMATTER_RE.exec(raw);
  return m ? raw.slice(m[0].length) : raw;
}

/**
 * Markdown reduced to the words in it.
 *
 * Fenced blocks go entirely — a card opening with three lines of YAML or
 * JavaScript says nothing about the note. Everything else keeps its text and
 * loses its markers: `[label](url)` and `[[target|label]]` become the label,
 * `![alt](src)` disappears, and heading/list/quote prefixes are dropped.
 */
export function toPlainText(markdown: string): string {
  return (
    markdown
      // Fenced code and its content.
      .replace(/^[ \t]*(```|~~~)[\s\S]*?^[ \t]*\1[ \t]*$/gm, "")
      // An unterminated fence runs to the end of the note.
      .replace(/^[ \t]*(```|~~~)[\s\S]*$/m, "")
      .replace(/<!--[\s\S]*?-->/g, "")
      // Images first: `![alt](src)` must not survive as its alt text.
      .replace(/!\[[^\]]*\]\([^)]*\)/g, "")
      .replace(/!\[\[[^\]]*\]\]/g, "")
      .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
      // `[[target|label]]` shows the label, `[[target]]` the target.
      .replace(/\[\[([^\]|]+)\|([^\]]*)\]\]/g, "$2")
      .replace(/\[\[([^\]]+)\]\]/g, "$1")
      .replace(/<[^>\n]+>/g, "")
      // Line prefixes: headings, quotes, list bullets, task boxes.
      .replace(/^[ \t]*#{1,6}[ \t]+/gm, "")
      .replace(/^[ \t]*>[ \t]?/gm, "")
      .replace(/^[ \t]*(?:[-*+]|\d+[.)])[ \t]+(?:\[[ xX]\][ \t]+)?/gm, "")
      // A horizontal rule carries no words at all.
      .replace(/^[ \t]*(?:-{3,}|\*{3,}|_{3,})[ \t]*$/gm, "")
      .replace(/`([^`\n]*)`/g, "$1")
      .replace(/(\*\*|__|~~)(.*?)\1/g, "$2")
      .replace(/(?<![\w*])\*([^*\n]+)\*(?!\w)/g, "$1")
      .replace(/[ \t]+/g, " ")
      .replace(/\n{2,}/g, "\n")
      .split("\n")
      .map((line) => line.trim())
      .filter((line) => line !== "")
      .join("\n")
      .trim()
  );
}

/** Cuts at a word boundary and adds an ellipsis, or returns `text` unchanged. */
export function clip(text: string, max = EXCERPT_LENGTH): string {
  if (text.length <= max) return text;
  const cut = text.slice(0, max);
  const lastSpace = cut.lastIndexOf(" ");
  // CJK has no spaces, so a cut with none in sight is taken as it falls.
  return `${(lastSpace > max * 0.6 ? cut.slice(0, lastSpace) : cut).trimEnd()}…`;
}

/** File name with its extension dropped: `Folder/A Note.md` → `A Note`. */
export function noteName(path: string): string {
  const base = path.split("/").pop() ?? path;
  return base.replace(/\.[^.]+$/, "");
}

/** Everything a card needs about one note, from its path and its content. */
export function notePreview(
  path: string,
  content: string,
  excerptLength = EXCERPT_LENGTH,
): NotePreview {
  const slash = path.lastIndexOf("/");
  const name = noteName(path);

  const front = FRONTMATTER_RE.exec(content);
  const fromFront = front ? stripQuotes(TITLE_LINE_RE.exec(front[1])?.[1] ?? "") : "";
  const body = noteBody(content);
  const h1 = FIRST_H1_RE.exec(body)?.[1]?.trim() ?? "";
  const title = fromFront || h1 || name;

  // The heading is already the card's title, so repeating it as the first line
  // of the excerpt wastes the only two lines a card has.
  const plain = toPlainText(body);
  const withoutTitle =
    h1 && plain.startsWith(h1) ? plain.slice(h1.length).trimStart() : plain;

  return {
    path,
    dir: slash >= 0 ? path.slice(0, slash) : "",
    name,
    title,
    excerpt: clip(withoutTitle, excerptLength),
    icon: noteIcon(content),
    color: noteColor(content),
    tags: extractTags(content),
  };
}
