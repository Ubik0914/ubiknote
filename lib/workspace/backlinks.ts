import { resolveNoteTarget } from "./resolve";

// `[[target]]`, `[[target|alias]]`, `[[target#heading]]`, `![[embed]]` — the
// same shape lib/workspace/rename.ts rewrites, so a link this finds is a link
// a rename would have followed.
const WIKI_LINK = /(!?)\[\[([^[\]]+)\]\]/g;

export type Backlink = {
  /** The note the link is written in. */
  from: string;
  /** 1-based line number of the line holding it. */
  line: number;
  /** That line, trimmed. */
  text: string;
  /** True for `![[…]]`, which embeds the target rather than linking to it. */
  embed: boolean;
};

/** Longer than this and a line is cut, so one dense note cannot flood the reply. */
const MAX_LINE_CHARS = 300;

/**
 * Every wiki link in `content` that resolves to `target`.
 *
 * Resolution goes through resolveNoteTarget, the same function the renderer and
 * the rename use, so "what links here" and "what a rename would rewrite" are
 * the same set. That matters more than it sounds: a bare `[[Meeting]]` resolves
 * by basename and may well belong to a different note of that name, and a
 * backlink list that counted it would be pointing at a relationship the app
 * itself does not believe in.
 */
export function backlinksIn(
  from: string,
  content: string,
  target: string,
  allPaths: string[],
): Backlink[] {
  const found: Backlink[] = [];
  const lines = content.split("\n");
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (!line.includes("[[")) continue;
    WIKI_LINK.lastIndex = 0;
    let match: RegExpExecArray | null;
    let hit: { embed: boolean } | null = null;
    while ((match = WIKI_LINK.exec(line)) !== null) {
      const inner = match[2];
      const pipe = inner.indexOf("|");
      const targetPart = pipe >= 0 ? inner.slice(0, pipe) : inner;
      if (resolveNoteTarget(targetPart, allPaths) === target) {
        hit = { embed: match[1] === "!" };
        break;
      }
    }
    if (!hit) continue;
    const text = line.trim();
    found.push({
      from,
      line: i + 1,
      text: text.length > MAX_LINE_CHARS ? `${text.slice(0, MAX_LINE_CHARS)}…` : text,
      embed: hit.embed,
    });
  }
  return found;
}

/** Renders backlinks as the text a model reads. */
export function formatBacklinks(target: string, links: Backlink[], truncated: boolean): string {
  if (links.length === 0) return `Nothing links to ${target}.`;
  const out: string[] = [];
  let current = "";
  for (const link of links) {
    if (link.from !== current) {
      out.push(link.from);
      current = link.from;
    }
    out.push(`  ${link.line}:${link.embed ? " (embed)" : ""} ${link.text}`);
  }
  if (truncated) {
    out.push("", "(more notes were searched than could be read — this list may be incomplete)");
  }
  return out.join("\n");
}
