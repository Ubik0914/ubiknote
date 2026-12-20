"use client";

import Link from "next/link";
import { useState } from "react";

import { useT } from "@/components/i18n";
import { SANDBOX_ALLOW } from "@/lib/markdown/html-sandbox";
import { baseName, dirName } from "@/lib/workspace/path";
import { workspaceRootHref } from "@/lib/workspace/workspace-ref";

/**
 * An `.html` file in the workspace, shown as the page it is.
 *
 * The file is handed to an `<iframe srcdoc>` **unchanged** — no sanitising, no
 * wrapper document, no stylesheet of ours. A page that was written to be a
 * page should come out the way a browser would draw it, styles and scripts
 * and all, which is exactly what nothing-but-containment buys: the `sandbox`
 * withholds `allow-same-origin`, so the frame has an opaque origin and this
 * app is cross-origin to it. No cookies, no storage, no reading of this
 * document, nothing shared but the pixels. The reasoning in full, and what
 * else the sandbox withholds, is in lib/markdown/html-sandbox.ts — the same
 * policy the ```sandbox fence runs under, which is the point: one answer to
 * "render somebody's HTML", not two.
 *
 * `srcDoc` rather than a `src` pointing at the asset route, for the same
 * reason the fence uses it: nothing is fetched by the frame, so there is no
 * URL for the page to be redirected to and no request carrying this session.
 */
export function HtmlFileView({
  owner,
  repo,
  path,
  html,
}: {
  owner: string;
  repo: string;
  path: string;
  html: string;
}) {
  const t = useT();
  const [showingSource, setShowingSource] = useState(false);
  const folder = dirName(path);

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex shrink-0 items-center gap-2 px-3 py-2">
        <Link
          href={workspaceRootHref(owner, repo)}
          className="min-w-0 truncate text-xs text-ink-muted hover:text-ink-label"
          title={path}
        >
          {folder ? `${folder}/` : ""}
          <span className="font-medium text-ink-label">
            {baseName(path)}
          </span>
        </Link>
        <span className="rounded-full border border-line px-2 py-0.5 text-[10px] uppercase tracking-wide text-ink-faint">
          {t("html.sandboxed")}
        </span>
        <button
          type="button"
          onClick={() => setShowingSource((v) => !v)}
          className="ml-auto shrink-0 rounded-md border border-line bg-zinc-50 px-2.5 py-1 text-xs text-ink-detail transition hover:bg-fill dark:bg-zinc-900"
        >
          {showingSource ? t("html.showPage") : t("html.showSource")}
        </button>
      </div>

      {showingSource ? (
        // The source is text, so it is text: no highlighting, nothing that
        // could run, and selectable for copying.
        <pre className="min-h-0 flex-1 overflow-auto px-3 pb-3 text-xs leading-relaxed text-ink-soft">
          <code>{html}</code>
        </pre>
      ) : (
        <iframe
          srcDoc={html}
          sandbox={SANDBOX_ALLOW}
          referrerPolicy="no-referrer"
          title={baseName(path)}
          // The frame is the page here, so it takes the room rather than
          // reporting a height back: a whole document is as tall as it likes,
          // and scrolling inside it is what a page does.
          className="min-h-0 w-full flex-1 border-0 bg-surface-deep"
        />
      )}
    </div>
  );
}
