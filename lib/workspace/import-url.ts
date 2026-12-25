// Naming and placing a note that came from a web page.
//
// The import dialog (components/url-import-dialog.tsx) does the fetching and
// the saving; this is the part worth testing on its own — what the file ends up
// called, and where.

import { deriveNoteName, uniqueAttachmentName } from "@/lib/workspace/path";
import type { TreeNode } from "@/lib/workspace/tree";
import { timestampName } from "@/lib/workspace/untitled-name";

/** Every file path in the tree, flattened — what a name has to avoid. */
export function blobPaths(nodes: TreeNode[]): string[] {
  const out: string[] = [];
  const walk = (list: TreeNode[]) => {
    for (const node of list) {
      if (node.type === "file") out.push(node.path);
      else walk(node.children);
    }
  };
  walk(nodes);
  return out;
}

/**
 * Where an imported page is filed: the page's title as the filename, in `dir`,
 * with a number appended if that name is taken — the same dedupe the rest of
 * the workspace uses. A page with no usable title falls back to a timestamp, which
 * is always available and always sorts.
 */
export function importPath({
  dir,
  markdown,
  existingPaths,
  now,
}: {
  dir: string;
  /** The assembled note text; its first line carries the title. */
  markdown: string;
  existingPaths: string[];
  now?: Date;
}): string {
  const stem = deriveNoteName(markdown) || timestampName(now);
  const name = uniqueAttachmentName(dir, `${stem}.md`, existingPaths);
  return dir ? `${dir}/${name}` : name;
}

/** What went wrong, in words, for a failed `/api/url-to-markdown` call. */
export function importErrorMessage(status: number): string {
  if (status === 401) return "取り込みにはサインインが必要です";
  if (status === 429) return "取り込みの回数制限に達しました。時間をおいて再試行してください";
  if (status === 415) return "HTML ページではないため取り込めません";
  if (status === 422) return "本文を読み取れませんでした";
  if (status === 400) return "この URL は取り込めません";
  return "ページを取得できませんでした";
}
