"use client";

// Fetch a web page, turn it into Markdown and save it as a new note: the one
// import, shared by the + menu's dialog (components/url-import-dialog.tsx) and
// the clip-by-address page (components/url-import-run.tsx).

import { articleMarkdown } from "@/lib/markdown/article";
import { importErrorMessage, importPath } from "@/lib/workspace/import-url";
import { saveDraft, type SaveNoteError } from "@/lib/workspace/save-note";

export type ImportOutcome = { ok: true; path: string } | { ok: false; message: string };

export async function importUrlToNote({
  owner,
  repo,
  branch,
  dir,
  url,
  existingPaths,
}: {
  owner: string;
  repo: string;
  branch: string;
  dir: string;
  url: string;
  existingPaths: string[];
}): Promise<ImportOutcome> {
  try {
    const res = await fetch(`/api/url-to-markdown?url=${encodeURIComponent(url)}`);
    if (!res.ok) return { ok: false, message: importErrorMessage(res.status) };
    const data = (await res.json()) as { url?: string; title?: string | null; markdown?: string };
    if (!data.markdown) return { ok: false, message: "本文を読み取れませんでした" };
    const content = articleMarkdown({
      title: data.title ?? null,
      url: data.url ?? url,
      markdown: data.markdown,
    });
    const path = importPath({ dir, markdown: content, existingPaths });
    await saveDraft({ owner, repo, path, branch, content, message: `Import ${data.url ?? url}` });
    return { ok: true, path };
  } catch (err) {
    const status = (err as SaveNoteError)?.status;
    return {
      ok: false,
      message:
        status === 409
          ? "同じ名前のノートがすでにあります"
          : status === 403
            ? "このワークスペースに書き込む権限がありません"
            : "取り込みに失敗しました",
    };
  }
}
