"use client";

import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";

import { WorkspaceShell } from "@/components/workspace-shell";
import { NoteSkeleton } from "@/components/skeletons";
import {
  LOCAL_BRANCH,
  LOCAL_OWNER,
  LOCAL_REPO,
  noteHref,
} from "@/lib/workspace/workspace-ref";
import { listPaths, seedIfEmpty } from "@/lib/workspace/local-store";
import { useLocalBackendInfo } from "@/components/use-local-backend";
import { LocalStoragePicker } from "@/components/local/local-storage-picker";
import { LocalErrorBoundary, LocalRecovery } from "@/components/local/local-recovery";
import {
  OPEN_TIMEOUT_MS,
  clearRecoveryMark,
  withTimeout,
} from "@/lib/workspace/local-recovery";
import { subscribe } from "@/lib/workspace/events";
import { buildFileTree, type TreeNode } from "@/lib/workspace/tree";
import {
  readLocalWorkspaceConfig,
  type AppConfigDefaults,
} from "@/lib/workspace/local-config";
import type { ResolvedWorkspaceConfig } from "@/lib/axisnote/workspace-config";
import type { ThemeOption } from "@/lib/workspace/settings-types";
import { paneOf } from "@/lib/workspace/pane-window";
import { readLastWorkspace } from "@/lib/workspace/last-workspace";

// Client wrapper that drives the real <WorkspaceShell> from the local store. It
// mirrors what the server-side /workspace layout does (build the tree, pass it
// in) but reads the browser-side store instead of GitHub, and re-reads on every
// local mutation so the shared file tree stays in sync without a server refresh.
//
// Which store, though, is a question with two answers — a folder on disk or
// browser storage — and it is asked before anything is read. Until it has been
// answered there is no tree to build, so this renders the picker in place of
// the shell rather than quietly picking one.

function pathsToTree(paths: string[]): TreeNode[] {
  return buildFileTree(
    paths.map((p) => ({ path: p, mode: "100644", type: "blob" as const, sha: "" })),
  );
}

/**
 * The local workspace, inside the boundary that turns anything it throws while
 * rendering — the picker, the shell, a page — into a reset (LocalRecovery)
 * rather than the app's generic error page.
 */
export function LocalWorkspaceShell(props: {
  children: React.ReactNode;
  themes?: ThemeOption[];
  appDefaults: AppConfigDefaults;
}) {
  return (
    <LocalErrorBoundary>
      <LocalWorkspaceShellInner {...props} />
    </LocalErrorBoundary>
  );
}

/** How long working out which store this is may take before it counts as stuck. */
const RESOLVE_TIMEOUT_MS = 10_000;

function LocalWorkspaceShellInner({
  children,
  // Passed in from the server layout rather than read here: the catalog is the
  // app's own `.axisnote/themes` on disk, which a browser-side component has
  // no way to enumerate.
  themes = [],
  appDefaults,
}: {
  children: React.ReactNode;
  themes?: ThemeOption[];
  /** The app's `.axisnote` settings, appearance and shortcuts. */
  appDefaults: AppConfigDefaults;
}) {
  const [nodes, setNodes] = useState<TreeNode[] | null>(null);
  // The workspace's own config, read from its store before the shell is drawn
  // — the shell reads these once, as its defaults, so a late answer would be
  // one it never saw.
  const [config, setConfig] = useState<ResolvedWorkspaceConfig | null>(null);
  // Opening failed — threw, or never finished. Once set, the workspace is not
  // drawn at all: it resets and starts again at the store question.
  const [failure, setFailure] = useState<unknown>(null);
  const backend = useLocalBackendInfo();
  const chosen = backend.chosen;
  const pathname = usePathname();
  const router = useRouter();

  // Landing at /local fresh (not via "/", which already does this) sends you
  // straight back to the note you last had open here. Only on this
  // component's first mount — LocalWorkspaceShell stays mounted across every
  // /local/* navigation, and re-checking on every return to the root would
  // make closing a note redirect you right back into it.
  const checkedInitialRedirect = useRef(false);
  useEffect(() => {
    // Wait for the store question to be answered: reopening the last note
    // before there is a store to open it from just shows an empty note.
    if (!chosen) return;
    if (checkedInitialRedirect.current) return;
    checkedInitialRedirect.current = true;
    // A pane says which page it is for: the home, here.
    if (pathname !== "/local" || paneOf() !== null) return;
    const last = readLastWorkspace();
    // Only when the last workspace was this one.
    if (last?.owner === LOCAL_OWNER && last.repo === LOCAL_REPO && last.notePath) {
      router.replace(noteHref(last.owner, last.repo, last.notePath));
    }
  }, [chosen, pathname, router]);

  useEffect(() => {
    // Nothing to read until the workspace knows where it is reading from.
    if (!chosen) return;
    let alive = true;
    // Every save announces a change, and most saves change no path: the tree
    // is rebuilt — and the whole shell re-rendered — only when the list of
    // paths is actually different.
    let shown: string | null = null;
    const reload = async () => {
      const paths = await listPaths();
      const key = paths.join("\n");
      if (!alive || key === shown) return;
      shown = key;
      setNodes(pathsToTree(paths));
    };
    const open = async () => {
      await seedIfEmpty();
      const refs = themes.map((t) => ({ slug: t.value, label: t.label }));
      // Never rejects: a file that cannot be read is a file the workspace
      // does not have, and the app's defaults stand in for it.
      const resolved = await readLocalWorkspaceConfig(appDefaults, refs);
      if (alive) setConfig(resolved);
      await reload();
    };
    // Opening is the one moment a failure means "this workspace cannot be
    // opened", rather than "that one write did not land": a rejection, or no
    // answer at all within the deadline. Either way the state behind it is
    // thrown away (LocalRecovery) instead of leaving a skeleton up for good.
    withTimeout(open(), OPEN_TIMEOUT_MS, "Opening the local workspace").then(
      // Opened: whatever reset got us here worked, and the next failure is a
      // new incident that starts again from the light reset.
      () => clearRecoveryMark(),
      (err) => {
        if (alive) setFailure(err ?? new Error("Opening the local workspace failed"));
      },
    );
    // Any create/rename/delete/move fires store-changed; re-read the tree. A
    // re-read that fails keeps the tree it had.
    const unsubscribe = subscribe("store-changed", () => void reload().catch(() => {}));
    return () => {
      alive = false;
      unsubscribe();
    };
    // `themes` and `appDefaults` come from the server layout and do not
    // change while it is mounted; the store choice is what this follows.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chosen]);

  // Working out which store this is reads only a little from IndexedDB; if it
  // has not answered by now, it is not going to.
  const resolved = backend.resolved;
  useEffect(() => {
    if (resolved) return;
    const timer = setTimeout(
      () => setFailure(new Error(`The local store did not resolve in ${RESOLVE_TIMEOUT_MS} ms`)),
      RESOLVE_TIMEOUT_MS,
    );
    return () => clearTimeout(timer);
  }, [resolved]);

  // Before hydration, and while the persisted folder handle is being checked,
  // neither the picker nor the tree is the right answer — showing the picker
  // here would flash it in front of someone whose folder is about to reopen.
  if (failure !== null) return <LocalRecovery reason={failure} />;

  if (!backend.resolved) {
    return (
      <div className="flex min-h-0 flex-1 items-center justify-center text-sm text-ink-quiet">
        Loading…
      </div>
    );
  }

  if (!chosen) return <LocalStoragePicker backend={backend} />;

  // A folder is chosen and its tree is being read — the workspace is opening,
  // so mirror the /vault layout's skeleton instead of a bare "Loading…".
  if (nodes === null || config === null) {
    return (
      <main className="flex min-h-0 flex-1 flex-col overflow-hidden">
        <NoteSkeleton />
      </main>
    );
  }

  return (
    <WorkspaceShell
      nodes={nodes}
      // Null on purpose: the settle-retry it feeds exists for GitHub's
      // replicas answering with a tree from before the write, and the local
      // store has none — a read here is the write, so there is nothing to
      // wait for.
      treeSha={null}
      owner={LOCAL_OWNER}
      repo={LOCAL_REPO}
      gitRef={LOCAL_BRANCH}
      themes={themes}
      defaultThemeSlug={config.defaultThemeSlug}
      settings={config.settings}
      defaultBaseColorScheme={config.appearance.baseColorScheme}
      defaultKeybindings={config.keybindings}
    >
      {children}
    </WorkspaceShell>
  );
}
