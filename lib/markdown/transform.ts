import { mediaKind } from "@/lib/workspace/media";
import { resolveAssetTarget, resolveNoteTarget } from "@/lib/workspace/resolve";
import { backendFor } from "@/lib/workspace/backend";
import { noteHref } from "@/lib/workspace/workspace-ref";
import { NOTE_EMBED_TITLE } from "@/lib/markdown/note-embed";
import { slugify } from "@/lib/markdown/slug";

type TransformContext = {
  owner: string;
  repo: string;
  ref: string;
  /** All blob paths in the repo, for link resolution. */
  allPaths: string[];
};

const EMBED_RE = /!\[\[([^\]]+?)\]\]/g;
const WIKILINK_RE = /\[\[([^\]]+?)\]\]/g;
// The closing `---` has to be a line of its own: a table written without outer
// pipes has a `--- | ---` row, and taking that for the close would drop
// everything above it from the page.
const FRONTMATTER_RE = /^---\r?\n[\s\S]*?\r?\n---[ \t]*(?:\r?\n|$)/;

/**
 * A note without its leading frontmatter block. The block is cut, never parsed
 * as YAML: a note that opens with `---` and never closes it (a horizontal rule
 * on the first line, say) has no block and comes back whole.
 */
export function stripFrontmatter(markdown: string): string {
  return markdown.replace(FRONTMATTER_RE, "");
}

/**
 * How many source lines {@link transformWikiSyntax} drops from the top (the
 * frontmatter block). The rest of the output is line-for-line the input, so a
 * line number from the rendered view plus this is the line in the note.
 */
export function strippedLineCount(markdown: string): number {
  const m = FRONTMATTER_RE.exec(markdown);
  if (!m) return 0;
  return m[0].split("\n").length - (m[0].endsWith("\n") ? 1 : 0);
}

/**
 * Rewrites wiki-style workspace syntax into standard Markdown that react-markdown renders:
 *  - `![[image.png]]`        -> ![](<the backend's asset URL>)
 *  - `[[Note]]`              -> [Note](/workspace/note/owner/repo/path)
 *  - `[[Note|Alias]]`        -> [Alias](/workspace/note/owner/repo/path)
 *  - `[[#Heading]]`          -> [Heading](#heading) — a section of this note
 *  - `[[Note#Heading]]`      -> [Note > Heading](/workspace/note/…/path#heading)
 *
 * Leading YAML frontmatter is stripped so it doesn't render as a thematic break
 * with key/value text. Fenced code blocks are left untouched. Unresolved targets
 * fall back to plain text so a broken link never produces a dead URL.
 */
export function transformWikiSyntax(
  markdown: string,
  ctx: TransformContext,
): string {
  let inFence = false;

  return stripFrontmatter(markdown)
    .split("\n")
    .map((line) => {
      const fence = line.match(/^\s*(```|~~~)/);
      if (fence) {
        inFence = !inFence;
        return line;
      }
      if (inFence) return line;

      // Embeds first, since they also start with `[[`.
      let out = line.replace(EMBED_RE, (_m, inner: string) =>
        renderEmbed(inner, ctx),
      );
      out = out.replace(WIKILINK_RE, (_m, inner: string) =>
        renderWikiLink(inner, ctx),
      );
      return out;
    })
    .join("\n");
}

function renderEmbed(inner: string, ctx: TransformContext): string {
  const [rawTarget, alt] = splitPipe(inner);
  const asset = resolveAssetTarget(rawTarget, ctx.allPaths);
  // A note rather than an attachment: drawn inside this one
  // (lib/markdown/note-embed.ts). Marked on an image, like attachments, so it
  // passes the sanitizer; the address is the note's own link, with the
  // section it names, if any, after the `#`.
  if (!asset || /\.md$/i.test(asset)) {
    const note = renderNoteEmbed(rawTarget, alt, ctx);
    if (note) return note;
  }
  const resolved = asset;
  const altText = (alt ?? rawTarget).trim();
  if (!resolved) return altText;

  // Where the asset is served from is the backend's business, not the
  // renderer's — this used to build a `/api/github/asset` URL by hand and then
  // ask whether this was the browser-only workspace, to avoid emitting one for
  // a backend that has no such route (#467). A backend without an asset store returns null, and the
  // embed degrades to its alt/target text instead of a broken image.
  const url = backendFor(ctx.owner, ctx.repo).assetUrl(
    ctx.owner,
    ctx.repo,
    ctx.ref,
    resolved,
  );
  if (!url) return altText;

  // Audio, video and PDFs are written as images too, marked with their kind
  // in the title, and drawn by the image renderer as a player or a viewer
  // (components/media-embed.tsx). An image is what lets them through the
  // sanitizer: the markup that plays them is built by our own component, never
  // taken from the note.
  const kind = mediaKind(resolved);
  const title = kind && kind !== "image" ? ` "${MEDIA_TITLE_PREFIX}${kind}"` : "";
  return `![${escapeAlt(altText)}](${url}${title})`;
}

function renderNoteEmbed(rawTarget: string, alt: string | undefined, ctx: TransformContext): string | null {
  const hash = rawTarget.indexOf("#");
  const notePart = (hash < 0 ? rawTarget : rawTarget.slice(0, hash)).trim();
  const section = hash < 0 ? "" : rawTarget.slice(hash + 1).trim();
  if (!notePart) return null;
  const resolved = resolveNoteTarget(notePart, ctx.allPaths);
  if (!resolved) return null;
  const label = (alt ?? (section ? `${notePart} > ${section}` : notePart)).trim();
  const fragment = section ? `#${encodeURIComponent(section)}` : "";
  return `![${escapeAlt(label)}](<${noteHref(ctx.owner, ctx.repo, resolved)}${fragment}> "${NOTE_EMBED_TITLE}")`;
}

/** The title an embedded attachment's image carries to say it is not an image. */
export const MEDIA_TITLE_PREFIX = "wsd-media:";

function renderWikiLink(inner: string, ctx: TransformContext): string {
  const [rawTarget, alias] = splitPipe(inner);
  // `Note#Heading`: the part after the first `#` is a section of that note,
  // and the part before it — empty for `[[#Heading]]` — is the note.
  const hash = rawTarget.indexOf("#");
  const notePart = (hash < 0 ? rawTarget : rawTarget.slice(0, hash)).trim();
  const section = hash < 0 ? "" : rawTarget.slice(hash + 1).trim();
  // Shown the way Obsidian shows it: the heading alone for a section of this
  // note, "Note > Heading" for one in another.
  const display = (
    alias ?? (section ? (notePart ? `${notePart} > ${section}` : section) : rawTarget)
  ).trim();
  // A block reference keeps its `^id` as written: it is an id, not a heading
  // to slug (lib/markdown/block-refs.ts).
  const fragment = !section
    ? ""
    : section.startsWith("^")
      ? `#${encodeURIComponent(section)}`
      : `#${encodeURIComponent(slugify(section))}`;

  if (!notePart) return section ? `[${escapeAlt(display)}](${fragment})` : display;

  const resolved = resolveNoteTarget(notePart, ctx.allPaths);
  if (!resolved) return display;
  return `[${escapeAlt(display)}](${noteHref(ctx.owner, ctx.repo, resolved)}${fragment})`;
}

// Wiki links use `|` to separate target from alias/size; take the first as path.
function splitPipe(inner: string): [string, string | undefined] {
  const idx = inner.indexOf("|");
  if (idx < 0) return [inner.trim(), undefined];
  return [inner.slice(0, idx).trim(), inner.slice(idx + 1)];
}

function escapeAlt(text: string): string {
  return text.replace(/]/g, "\\]");
}
