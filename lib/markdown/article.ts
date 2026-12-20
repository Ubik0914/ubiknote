// The note an imported page becomes.
//
// Kept apart from the extraction next door (article-extract.ts) because this
// half runs in the browser, where the paste menu assembles what it got back
// from the server, and the extraction's HTML pipeline has no business in that
// bundle.

/**
 * The note text an import writes: the page's title as a heading, the address it
 * came from, then the article. The source line is not decoration — a clipped
 * page with no way back to the original is a dead end six months later.
 */
export function articleMarkdown({
  title,
  url,
  markdown,
}: {
  title: string | null;
  url: string;
  markdown: string;
}): string {
  const heading = title ? `## ${title.replace(/\n+/g, " ").trim()}\n\n` : "";
  const source = `> 出典: <${url}>\n\n`;
  return `${heading}${source}${markdown}`.trimEnd();
}
