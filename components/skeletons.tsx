/**
 * Shared loading skeletons: route-level `loading.tsx` files, the Suspense
 * fallback in the workspace layout, and the client views that stand in for a
 * note while it is being read out of the browser's own store.
 */

/**
 * Placeholder mimicking a note: title, then paragraph lines, with the
 * shimmer every skeleton has (`.wsd-skeleton` in globals.css).
 *
 * The top clearance is the read view's own (note-view.tsx) rather than a
 * token gap, so the placeholder title sits exactly where the real one will:
 * the swap is a fade, not a jump.
 */
export function NoteSkeleton() {
  return (
    <div className="wsd-note-frame flex min-h-0 flex-1 flex-col overflow-hidden pb-6 pt-[var(--wsd-page-top)]">
      <div className="w-full wsd-skeleton">
        <div className="h-7 w-2/5 rounded-md bg-fill-strong" />
        <div className="mt-6 space-y-3">
          <div className="h-4 w-full rounded-md bg-fill-strong" />
          <div className="h-4 w-11/12 rounded-md bg-fill-strong" />
          <div className="h-4 w-4/5 rounded-md bg-fill-strong" />
        </div>
        <div className="mt-8 space-y-3">
          <div className="h-4 w-full rounded-md bg-fill-strong" />
          <div className="h-4 w-3/5 rounded-md bg-fill-strong" />
        </div>
      </div>
    </div>
  );
}

/**
 * The file tree's placeholder: rows at two indent levels from the top, and at
 * the foot the toolbar and the account row — where the live sidebar keeps
 * them (workspace-shell.tsx). It used to start with a strip of two buttons
 * over a rule, which is where the toolbar was before it moved down, so every
 * load showed the old layout for a moment before the real one replaced it.
 *
 * Desktop only, like the sidebar itself — below `md` the real one is an
 * overlay that starts closed, so a skeleton there would show a drawer the
 * user never opened.
 *
 * The width is `use-sidebar-resize`'s default (256px, `w-64`). A user who has
 * dragged theirs narrower or wider gets one reflow when the real sidebar
 * arrives with their stored width; that is a pane settling into place, which
 * is what a skeleton is for, and it cannot be avoided from the server, where
 * localStorage does not exist.
 */
function SidebarSkeleton() {
  // Indents and widths that read as a file tree rather than a stack of bars:
  // a couple of top-level folders, each with children under it.
  const rows: { indent: number; width: string }[] = [
    { indent: 0, width: "w-2/3" },
    { indent: 1, width: "w-1/2" },
    { indent: 1, width: "w-3/5" },
    { indent: 1, width: "w-2/5" },
    { indent: 0, width: "w-1/2" },
    { indent: 1, width: "w-3/5" },
    { indent: 1, width: "w-1/3" },
    { indent: 0, width: "w-3/5" },
    { indent: 0, width: "w-2/5" },
  ];
  return (
    <aside className="hidden w-64 shrink-0 flex-col border-r border-line-subtle/60 px-2 pb-2 pt-[calc(var(--wsd-top-inset)+0.75rem)] md:flex">
      <div className="wsd-skeleton min-h-0 flex-1 space-y-2.5 overflow-hidden px-1 pt-1.5">
        {rows.map((row, i) => (
          <div
            key={i}
            className={`h-3.5 rounded bg-fill-strong ${row.width}`}
            style={{ marginLeft: row.indent * 14 }}
          />
        ))}
      </div>
      <SidebarFooterSkeleton />
    </aside>
  );
}

/**
 * The foot of the sidebar while it loads: the toolbar's buttons, then the
 * account row's panel. Shared with the
 * cached paint (cached-workspace.tsx), so the two placeholders and the live
 * sidebar keep one shape.
 */
export function SidebarFooterSkeleton({ buttons = 2 }: { buttons?: number }) {
  return (
    <>
      <div className="wsd-skeleton flex shrink-0 items-center gap-1.5 px-1 pt-1">
        {Array.from({ length: buttons }, (_, i) => (
          <div key={i} className="h-8 w-8 rounded-lg bg-fill-strong" />
        ))}
      </div>
      <div className="wsd-skeleton -mx-2 -mb-2 mt-2 flex shrink-0 items-center gap-2 rounded-t-2xl border-x border-t border-line-subtle/60 px-4 py-3.5">
        <div className="h-6 w-6 shrink-0 rounded-full bg-fill-strong" />
        <div className="h-3.5 w-24 rounded bg-fill-strong" />
      </div>
    </>
  );
}

/**
 * The whole workspace while it is still being fetched: sidebar beside note.
 *
 * This is the layout's own fallback, not a route's. Opening a workspace means
 * a chain of GitHub reads (access → tree → settings → repo list) before the
 * first byte, and `loading.tsx` cannot cover a layout's own data — see the
 * Suspense boundary in app/workspace/[owner]/[repo]/layout.tsx. Without this
 * the browser simply held the previous page, blank on a cold URL, until all
 * of it had finished.
 */
/**
 * `content` stands in for the pane beside the sidebar. It defaults to a note,
 * which is what nearly every route under /workspace opens into — but not the
 * notes board, where a title bar and paragraph lines are the wrong shape and
 * read as the screen flickering on the way in. The caller that knows where it
 * is going passes the right one (components/workspace-opening-skeleton.tsx).
 */
export function WorkspaceSkeleton({ content }: { content?: React.ReactNode }) {
  return (
    <div
      role="status"
      aria-busy="true"
      aria-label="Opening workspace"
      className="flex min-h-0 flex-1"
    >
      <SidebarSkeleton />
      {content ?? (
        <main className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
          <NoteSkeleton />
        </main>
      )}
    </div>
  );
}
