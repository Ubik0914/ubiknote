// Put a note's in-page links back on the ids they are pointing at.
//
// The sanitiser renames every id a note supplies, prefixing it with
// `user-content-` (hast-util-sanitize calls this clobbering: a note that sets
// `id="search"` would otherwise shadow `document.search` for the whole page).
// It renames the ids and nothing else, which is correct for its own purpose
// and leaves anything linking to one pointing at a name that no longer exists.
//
// Footnotes are where that showed. remark-gfm builds the list at the foot of
// the note, numbers the references, and links the two together — and every one
// of those links was dead, both ways: the superscript went nowhere and so did
// the ↩ beside the note. The feature looked finished and did nothing.
//
// So this runs after the sanitiser and moves the links the same distance the
// ids moved. Only where the prefixed id is actually there: a link to `#summary`
// in a note whose own heading ids are not prefixed must be left exactly as it
// is, and "is there an element called `user-content-summary`" is the question
// that tells the two apart.

import type { Element, Root } from "hast";

/** The prefix the sanitiser puts on ids (hast-util-sanitize's default). */
export const CLOBBER_PREFIX = "user-content-";

function walk(node: Root | Element, visit: (el: Element) => void): void {
  for (const child of node.children) {
    if (child.type !== "element") continue;
    visit(child);
    walk(child, visit);
  }
}

/**
 * Rewrites `#name` links to `#user-content-name` where that id exists.
 *
 * Exported for its tests; the plugin below is the thin wrapper that makes it a
 * rehype step.
 */
export function alignAnchorIds(tree: Root): void {
  const ids = new Set<string>();
  walk(tree, (el) => {
    const id = el.properties?.id;
    if (typeof id === "string") ids.add(id);
  });
  if (ids.size === 0) return;
  walk(tree, (el) => {
    if (el.tagName !== "a") return;
    const href = el.properties?.href;
    if (typeof href !== "string" || !href.startsWith("#") || href.length < 2) return;
    const name = href.slice(1);
    // Already pointing at something that is there, or at something that was
    // never renamed — either way, not ours to touch.
    if (ids.has(name)) return;
    if (ids.has(CLOBBER_PREFIX + name)) {
      el.properties.href = `#${CLOBBER_PREFIX}${name}`;
    }
  });
}

/** The same, as a rehype plugin. */
export function rehypeAnchorIds() {
  return (tree: Root) => {
    alignAnchorIds(tree);
  };
}
