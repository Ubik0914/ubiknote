"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import { usePathname } from "next/navigation";

import { CachedWorkspace } from "@/components/cached-workspace";
import { parseWorkspacePath } from "@/components/workspace-opening-skeleton";
import { readLastView, type LastView } from "@/lib/workspace/last-view";

/**
 * Whether the real workspace has mounted in this document yet, as an external
 * store rather than React state.
 *
 * It is written by a component that is not this one, and read during this
 * one's first render — which is the shape `useSyncExternalStore` exists for.
 * The obvious alternative, an effect that checks the flag and calls
 * `setState`, has two faults: it is a cascading render (the React Compiler
 * lint says so), and it still has to handle the shell mounting in the gap
 * between this render and that effect. Subscribing has neither problem.
 *
 * A full document load gets a fresh module, so there is nothing to reset.
 */
let shellMounted = false;
const listeners = new Set<() => void>();

function subscribe(onChange: () => void): () => void {
  listeners.add(onChange);
  return () => void listeners.delete(onChange);
}

const isShellMounted = () => shellMounted;
// Server-side there is no snapshot to paint from and nothing to cover, so the
// overlay renders nothing and the HTML carries the placeholder as before.
const serverSnapshot = () => true;

/** Called by the shell on mount. */
export function markWorkspaceReady(): void {
  if (shellMounted) return;
  shellMounted = true;
  for (const l of listeners) l();
}

/**
 * Draws the workspace this browser last saw, over the placeholder, until the
 * real one arrives.
 *
 * ## Why this is an overlay and not the placeholder itself
 *
 * It was the placeholder first — `WorkspaceOpeningSkeleton` read the snapshot
 * and drew it. That never rendered once. The layout's Suspense fallback is
 * *server*-rendered and streamed: the grey boxes are in the HTML the server
 * sends, and when the boundary resolves the server streams the real content
 * and swaps it in before React ever hydrates the fallback. So a client
 * component inside the fallback never mounts, and `localStorage` — which only
 * exists on the client — is never read. Measured on a note at 600ms a call:
 * the placeholder was on screen from 81ms to 669ms, and `data-cached-view`
 * appeared in neither the DOM nor the HTML, at any point.
 *
 * So the cached paint has to come from outside the boundary, where React does
 * hydrate while the boundary is still pending. That is this: a sibling of the
 * Suspense boundary, which hydrates on its own, reads the snapshot and covers
 * the placeholder for as long as the placeholder is what is underneath.
 *
 * ## What makes it go
 *
 * The shell calling `markWorkspaceReady()` on mount. Not a timer, and not the
 * placeholder disappearing — the real thing being on screen is the only event
 * that actually means "stop covering it", and anything else is a guess that
 * will sometimes uncover grey boxes or sometimes sit on top of a working app.
 *
 * If the shell is already mounted when this renders, it draws nothing at all.
 * That is the client-side navigation case: moving between notes inside a
 * workspace that is already open has nothing to cover.
 */
export function CachedWorkspaceOverlay() {
  const pathname = usePathname();
  const where = parseWorkspacePath(pathname);
  const done = useSyncExternalStore(subscribe, isShellMounted, serverSnapshot);

  // Read in a lazy initialiser so it is decided on the first render. An
  // effect would paint the overlay one frame *after* hydration, and the
  // margin being won is measured in frames.
  const [view] = useState<LastView | null>(() =>
    !shellMounted && where && !where.board ? readLastView(where.owner, where.repo) : null,
  );

  // A floor under the whole thing. The shell mounting is what normally takes
  // this down, and the shell is not the only thing the layout can resolve to:
  // a lapsed session renders the sign-in prompt, a repository with no commits
  // renders the offer to make the first note, a spent rate limit renders the
  // notice. None of those is the workspace, none of them calls
  // `markWorkspaceReady`, and without this the person would be left looking
  // at a cached copy of their notes with the thing they actually needed to
  // read sitting underneath it.
  //
  // Generous, because it is a backstop and not a schedule — anything it
  // catches is already a slow or unusual load, and cutting the cached paint
  // short on a merely slow one would be a flash of grey for nothing.
  const [expired, setExpired] = useState(false);
  useEffect(() => {
    if (done) return;
    const timer = setTimeout(() => setExpired(true), 8000);
    return () => clearTimeout(timer);
  }, [done]);

  if (done || expired || !view || !where) return null;

  return (
    <div
      // Over the placeholder, under anything the app puts in front on purpose
      // (dialogs sit at z-[60] and above). `inset-0` rather than a wrapper the
      // layout would have to leave room for: the placeholder underneath is
      // full-bleed too, so this lines up with it without either knowing about
      // the other.
      // A flex column, so the cached view's `flex-1` fills it: without that
      // it was only as tall as its rows and the sidebar's rule stopped short.
      className="fixed inset-0 z-[40] flex flex-col bg-[var(--background)]"
      style={{ paddingTop: "var(--header-h, 0px)" }}
    >
      <CachedWorkspace
        owner={where.owner}
        repo={where.repo}
        view={view}
        notePath={where.notePath}
      />
    </div>
  );
}
