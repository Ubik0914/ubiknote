// Convert pasted HTML into Markdown so rich clipboard content (from Notion,
// Google Docs, web pages, …) lands as clean Markdown blocks instead of a wall
// of text. Uses the same unified ecosystem as the renderer: parse HTML → hast,
// hast → mdast, serialize mdast → GFM Markdown. Synchronous so it can run inside
// a paste event handler.

import rehypeParse from "rehype-parse";
import rehypeRemark from "rehype-remark";
import remarkGfm from "remark-gfm";
import remarkStringify from "remark-stringify";
import { unified } from "unified";

import {
  cellBreakHandlers,
  rehypeInlineCells,
} from "@/lib/markdown/rehype-inline-cells";

const processor = unified()
  .use(rehypeParse, { fragment: true })
  // A pasted table can hold a list in a cell; a GFM row cannot. Flatten those
  // to `<br>`-separated lines first, or the newline ends the row and the rest
  // of the table falls out as loose text.
  .use(rehypeInlineCells)
  .use(rehypeRemark, { handlers: cellBreakHandlers })
  .use(remarkGfm)
  .use(remarkStringify, {
    bullet: "-",
    emphasis: "_",
    strong: "*",
    fence: "`",
    fences: true,
    listItemIndent: "one",
    rule: "-",
  });

/** Convert an HTML fragment to Markdown. Returns "" when there's nothing usable. */
export function htmlToMarkdown(html: string): string {
  try {
    return String(processor.processSync(html)).replace(/\n+$/, "");
  } catch {
    return "";
  }
}
