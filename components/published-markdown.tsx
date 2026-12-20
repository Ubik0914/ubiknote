"use client";

import { MarkdownView } from "@/components/markdown-view";

/**
 * A published note's body (#867). A client component because the renderer's
 * image and media parts use hooks; it is still rendered on the server first,
 * so the page's text is in its HTML.
 */
export function PublishedMarkdown({ content }: { content: string }) {
  return <MarkdownView content={content} />;
}
