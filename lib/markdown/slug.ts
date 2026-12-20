/**
 * A heading's anchor slug, GitHub-style: lower-cased, punctuation dropped,
 * whitespace runs turned into one `-`.
 *
 * Letters and digits are kept in any script. The first version kept only
 * `\w`, which is ASCII — so a Japanese heading slugged to the empty string,
 * every heading in a Japanese note had `id=""`, and neither the docs' on-page
 * outline nor a `#見出し` link could find anything. `\p{L}`/`\p{N}` (plus
 * `\p{M}` for the marks some scripts combine with) are a superset of what
 * `\w` kept, so English slugs come out exactly as they did.
 */
export function slugify(text: string): string {
  return text
    .trim()
    .toLowerCase()
    .replace(/[^\p{L}\p{M}\p{N}\s_-]/gu, "")
    .replace(/\s+/g, "-");
}

/**
 * Slugs for a document's headings in order, with repeats numbered the way
 * GitHub numbers them: `notes`, `notes-1`, `notes-2`. A note with two
 * "メモ" sections otherwise has two elements with one id, and a link to the
 * second can only ever reach the first.
 *
 * One slugger per document; call it once per heading, top to bottom. The
 * rendered ids (rehype-heading-ids.ts), the outline and the docs' table of
 * contents all number through one of these, so they agree.
 */
export function createSlugger(): (text: string) => string {
  const used = new Set<string>();
  return (text) => {
    // A heading with nothing sluggable in it ("!!!") still needs a name.
    const base = slugify(text) || "section";
    let slug = base;
    for (let n = 1; used.has(slug); n += 1) slug = `${base}-${n}`;
    used.add(slug);
    return slug;
  };
}

/**
 * The ids a `#fragment` could mean, most literal first.
 *
 * A link is written by a person, not copied from the DOM, so `#Install Guide`,
 * `#install-guide` and `#%E8%A6%8B%E5%87%BA%E3%81%97` should all land on the
 * same heading: the fragment as written, then decoded, then slugged.
 */
export function fragmentCandidates(fragment: string): string[] {
  const raw = fragment.replace(/^#/, "");
  let decoded = raw;
  try {
    decoded = decodeURIComponent(raw);
  } catch {
    // A stray `%` is just a character in somebody's heading.
  }
  return [...new Set([raw, decoded, slugify(decoded)].filter(Boolean))];
}

/** Extracts the plain-text content from a React heading child for slugging. */
export function nodeToText(children: unknown): string {
  if (typeof children === "string" || typeof children === "number") {
    return String(children);
  }
  if (Array.isArray(children)) {
    return children.map(nodeToText).join("");
  }
  if (
    children &&
    typeof children === "object" &&
    "props" in children &&
    (children as { props?: { children?: unknown } }).props
  ) {
    return nodeToText(
      (children as { props: { children?: unknown } }).props.children,
    );
  }
  return "";
}
