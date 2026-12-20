"use client";

import { useState } from "react";
import { usePathname } from "next/navigation";

import { CachedWorkspace } from "@/components/cached-workspace";
import { HomeScreenSkeleton } from "@/components/home/home-screen";
import { WorkspaceSkeleton } from "@/components/skeletons";
import { readLastView, type LastView } from "@/lib/workspace/last-view";

/**
 * What the pathname says the browser is opening. The layout's fallback is the
 * first thing on screen on a cold URL, and `usePathname()` already holds the
 * destination here, which is what makes any of this answerable before the
 * server has spoken.
 */
export function parseWorkspacePath(pathname: string): {
  owner: string;
  repo: string;
  notePath?: string;
  board: boolean;
} | null {
  const seg = pathname.split("/").filter(Boolean).map(decodeURIComponent);
  if (seg[0] !== "workspace") return null;
  // /workspace/note/<owner>/<repo>/<...path>
  if (seg[1] === "note") {
    if (seg.length < 5) return null;
    return { owner: seg[2], repo: seg[3], notePath: seg.slice(4).join("/"), board: false };
  }
  // /workspace/<owner>/<repo>[/...]
  if (seg.length < 3) return null;
  const rest = seg.slice(3);
  // The older address, still served: /workspace/<owner>/<repo>/note/<...path>
  if (rest[0] === "note" && rest.length > 1) {
    return { owner: seg[1], repo: seg[2], notePath: rest.slice(1).join("/"), board: false };
  }
  return { owner: seg[1], repo: seg[2], board: rest[0] === "notes" };
}

/**
 * The workspace layout's Suspense fallback.
 *
 * The layout awaits a chain of GitHub reads before anything below it can
 * render, so this is the very first thing on screen when somebody lands on a
 * URL cold — measured against the stand-in at 120ms a call, about 700ms of it
 * cold and 145ms warm, with the note's own read after that.
 *
 * For all that time this used to draw grey boxes. It now draws the workspace
 * as this browser last saw it, when it saw it recently enough to be worth
 * drawing (lib/workspace/last-view.ts), and falls back to the grey boxes when
 * it did not: a first visit, a cleared browser, a workspace opened on this
 * device for the first time.
 *
 * Which shape, when there is no cache, is still picked by destination. A note
 * placeholder while the notes board is loading means the first paint is a
 * title and paragraph lines, replaced a moment later by a grid of cards, and
 * the board's own placeholder cannot prevent that because it is not mounted
 * yet.
 */
export function WorkspaceOpeningSkeleton() {
  const pathname = usePathname();
  const where = parseWorkspacePath(pathname);

  // Read once, in a lazy initialiser, so it happens on the first render
  // rather than in an effect a frame later — the margin this is trying to win
  // is exactly that size. `localStorage` is synchronous, which is why this
  // cache is there and not in IndexedDB.
  //
  // Server-rendered, `localStorage` does not exist and this is null, so the
  // markup that arrives in the HTML is the placeholder. The cached view
  // appears when the client takes over. That is deliberate: this is one
  // device's private snapshot of somebody's notes, and it has no business in
  // a server response.
  const [cached] = useState<LastView | null>(() =>
    where ? readLastView(where.owner, where.repo) : null,
  );

  if (where && cached && !where.board) {
    return (
      <div role="status" aria-busy="true" aria-label="Opening workspace" className="flex min-h-0 flex-1">
        <CachedWorkspace
          owner={where.owner}
          repo={where.repo}
          view={cached}
          notePath={where.notePath}
        />
      </div>
    );
  }

  return (
    <WorkspaceSkeleton
      content={pathname.endsWith("/notes") ? <HomeScreenSkeleton /> : undefined}
    />
  );
}
