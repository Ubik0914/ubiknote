"use client";

// The page behind a clip-by-address link (lib/workspace/import-address.ts):
// it imports the page as soon as it opens, then replaces itself with the new
// note — replaces, so Back returns to where you were rather than importing the
// page a second time. If the import fails it stays, says why, and offers to
// try again.

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { emitToast } from "@/components/toast";
import { importUrlToNote } from "@/lib/workspace/import-url-run";
import { listPaths } from "@/lib/workspace/local-store";
import { baseName } from "@/lib/workspace/path";
import { workspaceWasWritten } from "@/lib/workspace/tree-settle";
import { noteHref, workspaceRootHref } from "@/lib/workspace/workspace-ref";

type State = { kind: "running" } | { kind: "failed"; message: string };

export function UrlImportRun({
  owner,
  repo,
  branch,
  dir,
  url,
  existingPaths,
  readOnly = false,
}: {
  owner: string;
  repo: string;
  branch: string;
  dir: string;
  url: string;
  /**
   * Every file path in the workspace, so the new name doesn't collide. Omitted
   * for the local workspace, whose files only the browser can list.
   */
  existingPaths?: string[];
  readOnly?: boolean;
}) {
  const router = useRouter();
  const [state, setState] = useState<State>(
    readOnly
      ? { kind: "failed", message: "このワークスペースは読み取り専用のため取り込めません" }
      : { kind: "running" },
  );
  // One import per visit: development mode runs effects twice, and a second
  // run would save the page twice under two names.
  const started = useRef(false);

  const run = useCallback(async () => {
    setState({ kind: "running" });
    const paths = existingPaths ?? (await listPaths());
    const result = await importUrlToNote({ owner, repo, branch, dir, url, existingPaths: paths });
    if (!result.ok) {
      setState({ kind: "failed", message: result.message });
      return;
    }
    emitToast("success", `「${baseName(result.path)}」を取り込みました`);
    workspaceWasWritten();
    router.replace(noteHref(owner, repo, result.path));
    router.refresh();
  }, [owner, repo, branch, dir, url, existingPaths, router]);

  useEffect(() => {
    if (readOnly || started.current) return;
    started.current = true;
    void run();
  }, [readOnly, run]);

  const failed = state.kind === "failed";

  return (
    <main className="flex min-h-0 flex-1 items-center justify-center p-6">
      <div
        className="w-full max-w-md rounded-xl border border-line bg-surface p-5 text-sm shadow-sm"
        data-testid="url-import-run"
        aria-busy={!failed}
      >
        <h1 className="text-base font-semibold text-ink">
          {failed ? "取り込めませんでした" : "URL から取り込み中…"}
        </h1>
        <p className="mt-2 break-all text-xs text-ink-muted">{url}</p>
        <p className="mt-1 text-xs text-ink-muted">
          保存先: {dir ? `${dir}/` : "Workspace直下"}
        </p>
        {failed ? (
          <>
            <p role="alert" className="mt-4 text-red-600 dark:text-red-400">
              {state.message}
            </p>
            <div className="mt-4 flex flex-wrap justify-end gap-2">
              <Link
                href={workspaceRootHref(owner, repo)}
                className="rounded-md px-3 py-2 text-ink-detail hover:bg-fill"
              >
                ワークスペースへ戻る
              </Link>
              <a
                href={url}
                target="_blank"
                rel="noopener noreferrer"
                className="rounded-md px-3 py-2 text-ink-detail hover:bg-fill"
              >
                元のページを開く
              </a>
              {!readOnly && (
                <button
                  type="button"
                  onClick={() => void run()}
                  className="rounded-md bg-blue-600 px-3 py-2 font-medium text-white hover:bg-blue-700 dark:bg-blue-500 dark:hover:bg-blue-400"
                >
                  もう一度試す
                </button>
              )}
            </div>
          </>
        ) : (
          <div className="mt-4 h-1 overflow-hidden rounded bg-fill">
            <div className="wsd-import-progress h-full w-1/3 rounded bg-blue-500" />
          </div>
        )}
      </div>
    </main>
  );
}
