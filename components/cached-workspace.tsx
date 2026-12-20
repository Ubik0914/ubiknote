"use client";

import Link from "next/link";

import { NoteSkeleton, SidebarFooterSkeleton } from "@/components/skeletons";
import { cachedTreeRows, type LastView } from "@/lib/workspace/last-view";
import { noteHref } from "@/lib/workspace/workspace-ref";

/**
 * The workspace as this browser last saw it, drawn while the real one loads.
 *
 * This stands exactly where the grey boxes stood, and is the same bet the
 * placeholder always made — that the shape about to arrive is roughly the
 * shape being drawn — taken further, because the browser knows the shape
 * precisely and was only ever guessing out of politeness.
 *
 * It is not the real sidebar. No folders open, there is no editor. What it
 * has are the names, in the same rows and the same styles the live sidebar
 * draws them in. The rows are real links, so a destination chosen in that
 * moment is followed rather than swallowed — a list you can see and cannot
 * use is a worse thing to show than a list that was never there.
 *
 * The note pane is the note placeholder, cache or no cache. It used to draw
 * the cached body as plain text, which put the note on screen in none of its
 * styling — raw syntax, no headings, grey — before it re-drew as itself. A
 * placeholder holds the place until the note can be drawn properly, and it is
 * the same placeholder the note's own loading state shows, so the shell
 * mounting underneath does not change what is there.
 *
 * Everything here is non-interactive beyond those links and carries
 * `aria-hidden`, because the live workspace underneath is what a screen
 * reader should be waiting on: the status role on the wrapper already says
 * the workspace is opening, and reading out a tree that is about to be
 * replaced would be reading it twice.
 */
export function CachedWorkspace({
  owner,
  repo,
  view,
  notePath,
}: {
  owner: string;
  repo: string;
  view: LastView;
  /** The note being opened, when the URL names one. */
  notePath?: string;
}) {
  const rows = cachedTreeRows(view.paths);

  return (
    // `data-cached-view` is how a probe tells this paint from the live
    // workspace. The two are deliberately the same words in the same places,
    // which makes them indistinguishable by content — and a measurement that
    // cannot tell them apart cannot say whether any of this helped.
    <div className="flex min-h-0 flex-1" data-cached-view="">
      <aside
        className="hidden w-64 shrink-0 flex-col overflow-hidden border-r border-line-subtle/60 px-2 pb-2 pt-[calc(var(--wsd-top-inset)+0.75rem)] md:flex"
        aria-hidden
      >
        {/* The names from the top, the toolbar and the account row at the
            foot — the live sidebar's layout. */}
        <div className="min-h-0 flex-1 overflow-hidden px-1">
          {rows.map((row) => (
            <Link
              key={row.path}
              href={noteHref(owner, repo, row.path)}
              // Matched to the real row's metrics (file-tree.tsx) so the swap
              // is the same text staying where it is, rather than a list
              // jumping by a few pixels under the pointer.
              className={`block truncate rounded-md py-1 pr-2 text-sm ${
                row.path === notePath
                  ? "bg-blue-100/70 text-ink dark:bg-blue-900/30"
                  : "text-ink-muted"
              }`}
              style={{ paddingLeft: 6 + row.depth * 14 }}
            >
              {row.name}
            </Link>
          ))}
        </div>
        <SidebarFooterSkeleton />
      </aside>

      <main className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden" aria-hidden>
        <NoteSkeleton />
      </main>
    </div>
  );
}
