import { createSlugger } from "@/lib/markdown/slug";

/** A single on-page table-of-contents entry (an h2 or h3 heading). */
export type TocEntry = {
  /** Heading level: 2 or 3. */
  depth: 2 | 3;
  /** Heading text. */
  text: string;
  /** Anchor slug (matches the id MarkdownView gives the rendered heading). */
  slug: string;
};

/**
 * Extracts h2/h3 headings from a Markdown body for the on-page outline, skipping
 * fenced code blocks so a `## ` inside a code sample isn't mistaken for a
 * heading. h1 is omitted — it's the page title, shown separately. Slugs match
 * {@link slugify}, so anchors line up with MarkdownView's heading ids.
 */
export function docHeadings(markdown: string): TocEntry[] {
  const out: TocEntry[] = [];
  // Every level goes through the slugger, not just the two listed: the
  // rendered ids number repeats across all headings, and skipping the h1s and
  // h4s here would number the same heading differently.
  const slug = createSlugger();
  let inFence = false;
  for (const line of markdown.split("\n")) {
    if (/^\s*(```|~~~)/.test(line)) {
      inFence = !inFence;
      continue;
    }
    if (inFence) continue;
    const m = line.match(/^(#{1,6})\s+(.+?)\s*#*\s*$/);
    if (!m) continue;
    const text = m[2].trim();
    const id = slug(text);
    const depth = m[1].length;
    if (depth === 2 || depth === 3) out.push({ depth, text, slug: id });
  }
  return out;
}
