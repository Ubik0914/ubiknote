import type { JsonLdNode } from "@/lib/seo/structured-data";

/**
 * Render structured data as `application/ld+json`.
 *
 * The content is JSON, not markup, so `dangerouslySetInnerHTML` is how it
 * gets there — React would otherwise escape the quotes and hand the crawler
 * something unparseable. `JSON.stringify` output is safe inside a script tag
 * with one exception: a literal `</script>` appearing in a string value would
 * close the tag early, so `<` is escaped. Every value here is ours, but the
 * doc titles and descriptions come from Markdown frontmatter, which is
 * content rather than code, and the escape costs nothing.
 */
export function JsonLd({ data }: { data: JsonLdNode | JsonLdNode[] }) {
  const json = JSON.stringify(data).replace(/</g, "\\u003c");
  return (
    <script
      type="application/ld+json"
      dangerouslySetInnerHTML={{ __html: json }}
    />
  );
}
