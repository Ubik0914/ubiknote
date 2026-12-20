import { resolveAssetTarget, resolveNoteTarget } from "./resolve";

// `[[target]]`, `[[target|alias]]`, `[[target#heading]]`, `![[embed]]`.
const WIKI_LINK = /(!?)\[\[([^\[\]]+)\]\]/g;

/**
 * Rewrites wiki links that point at `oldPath` so they point at `newPath`
 * instead, preserving the link's style: basename links stay basename links,
 * path links stay path links, and aliases / heading anchors / embeds are
 * kept as-is. Returns the rewritten content, or null when nothing changed.
 *
 * Matching mirrors how links are resolved for rendering (resolveNoteTarget),
 * so only links that actually resolve to the renamed note are touched —
 * an ambiguous basename that resolves to a different note is left alone.
 * Links inside code blocks are not distinguished (same as rendering).
 */
export function rewriteWikiLinks(
  content: string,
  oldPath: string,
  newPath: string,
  allPaths: string[],
): string | null {
  let changed = false;
  const out = content.replace(WIKI_LINK, (full, bang: string, inner: string) => {
    const pipe = inner.indexOf("|");
    const targetPart = pipe >= 0 ? inner.slice(0, pipe) : inner;
    const alias = pipe >= 0 ? inner.slice(pipe) : "";
    const hash = targetPart.indexOf("#");
    const base = hash >= 0 ? targetPart.slice(0, hash) : targetPart;
    const anchor = hash >= 0 ? targetPart.slice(hash) : "";

    if (resolveNoteTarget(base, allPaths) !== oldPath) return full;

    const hadMd = base.trim().toLowerCase().endsWith(".md");
    const hadSlash = base.includes("/");
    const newPathNoMd = newPath.replace(/\.md$/i, "");
    let target = hadSlash ? newPathNoMd : newPathNoMd.split("/").pop()!;
    if (hadMd) target += ".md";

    changed = true;
    return `${bang}[[${target}${anchor}${alias}]]`;
  });
  return changed ? out : null;
}

/**
 * Rewrites `![[embed]]` (and `[[link]]`) targets that point at an image
 * `oldPath` so they point at the renamed `newPath` instead — keeping the
 * link's style (basename embeds stay basename embeds, path embeds stay path
 * embeds) and its alias. Unlike {@link rewriteWikiLinks}, the image extension
 * is part of the target and is preserved. Returns null when nothing changed.
 *
 * Matching mirrors how embeds resolve for rendering (resolveAssetTarget), so
 * only embeds that actually resolve to the renamed image are touched.
 */
export function rewriteAssetLinks(
  content: string,
  oldPath: string,
  newPath: string,
  allPaths: string[],
): string | null {
  let changed = false;
  const out = content.replace(WIKI_LINK, (full, bang: string, inner: string) => {
    const pipe = inner.indexOf("|");
    const targetPart = pipe >= 0 ? inner.slice(0, pipe) : inner;
    const alias = pipe >= 0 ? inner.slice(pipe) : "";

    if (resolveAssetTarget(targetPart.trim(), allPaths) !== oldPath) return full;

    const hadSlash = targetPart.includes("/");
    const target = hadSlash ? newPath : newPath.split("/").pop()!;

    changed = true;
    return `${bang}[[${target}${alias}]]`;
  });
  return changed ? out : null;
}
