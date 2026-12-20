import { createSlugger } from "./slug";

export type OutlineItem = {
  level: number;
  text: string;
  slug: string;
  /**
   * 1-based source line of the heading.
   *
   * The slug only locates a heading in *rendered* output, which exists in read
   * mode and nowhere else. The line locates it in the note itself, so the
   * outline can point at a heading while you are editing too.
   */
  line: number;
};

/**
 * Extracts an outline from Markdown headings (`#`..`######`).
 * Skips fenced code blocks so `# comments` inside code aren't picked up.
 */
export function buildOutline(markdown: string): OutlineItem[] {
  const items: OutlineItem[] = [];
  // Numbered the way the rendered ids are (rehype-heading-ids.ts), so the
  // second "メモ" here is `メモ-1` there too.
  const slug = createSlugger();
  let inFence = false;

  const lines = markdown.split("\n");
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    const fence = line.match(/^\s*(```|~~~)/);
    if (fence) {
      inFence = !inFence;
      continue;
    }
    if (inFence) continue;

    const heading = line.match(/^(#{1,6})\s+(.*\S)\s*$/);
    if (heading) {
      const level = heading[1].length;
      const text = heading[2].replace(/#+\s*$/, "").trim();
      items.push({ level, text, slug: slug(text), line: i + 1 });
    }
  }

  return items;
}
