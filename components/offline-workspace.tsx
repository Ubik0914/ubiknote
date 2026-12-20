"use client";

import { usePathname } from "next/navigation";
import { useEffect, useMemo, useState, useSyncExternalStore } from "react";

import { NoteAside } from "@/components/note-aside";
import { NoteView } from "@/components/note-view";
import { NoteSkeleton } from "@/components/skeletons";
import { parseWorkspacePath } from "@/components/workspace-opening-skeleton";
import { FLUSHED_KEY } from "@/components/use-outbox-flush";
import { WorkspaceShell } from "@/components/workspace-shell";
import { buildOutline } from "@/lib/markdown/outline";
import type { AppConfigDefaults } from "@/lib/workspace/local-config";
import { readLastView } from "@/lib/workspace/last-view";
import { queuedEdits, subscribeOutbox } from "@/lib/workspace/outbox";
import { flushOutbox } from "@/lib/workspace/outbox-flush";
import { readStoredWorkspaceIndex } from "@/lib/workspace/search-index";
import type { IndexedDocument } from "@/lib/workspace/search-index-diff";
import type { ThemeOption } from "@/lib/workspace/settings-types";
import { readFrontmatter } from "@/lib/workspace/simple-frontmatter";
import { buildFileTree, type TreeNode } from "@/lib/workspace/tree";

/**
 * A GitHub workspace, read with no network.
 *
 * Online, a workspace page is drawn on the server from GitHub. Offline there
 * is no server, but this browser already holds what reading needs: the search
 * index keeps every note's text in IndexedDB (lib/workspace/search-index.ts),
 * warmed each time the workspace is opened. So the service worker
 * (public/sw.js) answers any /workspace address it cannot fetch with the page
 * this renders on (app/offline/workspace), and this draws the workspace from
 * that index — the tree from its paths, the note from its text.
 *
 * Notes can be edited here too. A save with no network is kept on this device
 * (lib/workspace/outbox.ts), and the queued text is what this draws for that
 * note from then on. When the connection comes back the queue is sent first
 * (lib/workspace/outbox-flush.ts) and then the page is loaded again, from the
 * server, as the real workspace.
 *
 * Nothing is drawn until the browser has mounted: the saved page is the same
 * HTML for every address, and it only hydrates cleanly if its first render
 * does not depend on which address that is.
 */

type Loaded = {
  ref: string;
  documents: IndexedDocument[];
  nodes: TreeNode[];
};

const subscribeNothing = () => () => {};

export function OfflineWorkspace({
  themes,
  defaultThemeSlug,
  appDefaults,
}: {
  themes: ThemeOption[];
  defaultThemeSlug: string;
  appDefaults: AppConfigDefaults;
}) {
  const mounted = useSyncExternalStore(subscribeNothing, () => true, () => false);
  const pathname = usePathname();
  const where = mounted ? parseWorkspacePath(pathname) : null;
  const owner = where?.owner ?? "";
  const repo = where?.repo ?? "";
  const [loaded, setLoaded] = useState<Loaded | null | "none">(null);

  useEffect(() => {
    if (!owner || !repo) return;
    let alive = true;
    const load = async () => {
      const [stored, queued] = await Promise.all([
        readStoredWorkspaceIndex(owner, repo),
        queuedEdits(owner, repo),
      ]);
      if (!alive) return;
      if (!stored || stored.documents.length === 0) {
        setLoaded("none");
        return;
      }
      // What was saved here and not sent yet is the note as it now stands
      // on this device. Its blob stays the indexed one: that is what the
      // next save is still based on.
      const byPath = new Map(queued.map((q) => [q.path, q.content]));
      const documents = stored.documents.map((d) =>
        byPath.has(d.path) ? { ...d, content: byPath.get(d.path)! } : d,
      );
      // The tree is every note the index holds, plus any the last view of the
      // tree listed that the index was not allowed to cover.
      const paths = new Set(documents.map((d) => d.path));
      for (const p of readLastView(owner, repo)?.paths ?? []) paths.add(p);
      setLoaded({
        ref: stored.ref,
        documents,
        nodes: buildFileTree(
          [...paths].map((path) => ({ path, mode: "100644", type: "blob" as const, sha: "" })),
        ),
      });
    };
    void load();
    const unsubscribe = subscribeOutbox(() => void load());
    return () => {
      alive = false;
      unsubscribe();
    };
  }, [owner, repo]);

  // Back online: send what was saved here, then become the real workspace.
  // The send comes first so the server's page is drawn with it already in.
  useEffect(() => {
    if (!owner || !repo) return;
    const back = () => {
      void flushOutbox(owner, repo)
        .catch(() => undefined)
        .then((report) => {
          if (report) {
            try {
              // Said on the page the reload brings, not on this one.
              const sent = report.sent.length + report.copied.length;
              if (sent) sessionStorage.setItem(FLUSHED_KEY, JSON.stringify(report));
            } catch {}
          }
          window.location.reload();
        });
    };
    window.addEventListener("online", back);
    return () => window.removeEventListener("online", back);
  }, [owner, repo]);

  if (!mounted || (where && loaded === null)) {
    return (
      <main className="flex min-h-0 flex-1 flex-col overflow-hidden">
        <NoteSkeleton />
      </main>
    );
  }

  if (!where || loaded === "none" || loaded === null) {
    return <NothingSaved />;
  }

  return (
    <WorkspaceShell
      nodes={loaded.nodes}
      treeSha={null}
      owner={owner}
      repo={repo}
      gitRef={loaded.ref}
      offline
      themes={themes}
      defaultThemeSlug={defaultThemeSlug}
      settings={appDefaults.settings}
      defaultBaseColorScheme={appDefaults.appearance.baseColorScheme}
      defaultKeybindings={appDefaults.keybindings}
    >
      {where.notePath ? (
        <OfflineNote
          key={where.notePath}
          owner={owner}
          repo={repo}
          gitRef={loaded.ref}
          path={where.notePath}
          documents={loaded.documents}
        />
      ) : (
        // The root: WorkspaceShell draws the file list in place of a blank child.
        <div className="flex flex-1" />
      )}
    </WorkspaceShell>
  );
}

function OfflineNote({
  owner,
  repo,
  gitRef,
  path,
  documents,
}: {
  owner: string;
  repo: string;
  gitRef: string;
  path: string;
  documents: IndexedDocument[];
}) {
  const doc = documents.find((d) => d.path === path);
  const allPaths = useMemo(() => documents.map((d) => d.path), [documents]);
  const content = doc?.content ?? "";
  const { data: frontmatter, body } = useMemo(() => readFrontmatter(content), [content]);
  const outline = useMemo(() => buildOutline(body), [body]);
  const stats = useMemo(() => {
    const trimmed = body.trim();
    return { words: trimmed ? trimmed.split(/\s+/).length : 0, chars: body.length };
  }, [body]);

  if (!doc) {
    return (
      <div className="flex flex-1 flex-col items-center justify-center gap-2 p-8 text-center">
        <p className="text-sm text-ink-detail">
          This note isn&apos;t saved on this device.
        </p>
        <p className="max-w-sm text-sm text-ink-dim">
          Only notes this browser has already read can be opened offline. It
          will open once you reconnect.
        </p>
      </div>
    );
  }

  return (
    <>
      <main className="flex min-h-0 flex-1 flex-col overflow-hidden">
        <NoteView
          owner={owner}
          repo={repo}
          path={path}
          branch={gitRef}
          sha={doc.sha}
          rawBody={content}
          renderedBody=""
          allPaths={allPaths}
          frontmatter={frontmatter}
        />
      </main>
      <NoteAside
        owner={owner}
        repo={repo}
        gitRef={gitRef}
        outline={outline}
        stats={stats}
        path={path}
      />
    </>
  );
}

function NothingSaved() {
  return (
    <div className="flex min-h-dvh flex-1 flex-col items-center justify-center bg-zinc-50 px-6 dark:bg-black">
      <div className="flex w-full max-w-sm flex-col items-center gap-4 rounded-lg border border-line-subtle bg-surface-deep p-8 text-center shadow-sm">
        <h1 className="text-xl font-semibold text-ink-strong">You are offline</h1>
        <p className="text-sm text-ink-secondary">
          This workspace hasn&apos;t been saved on this device yet. Open it once
          while online and its notes can be read here without a network.
        </p>
        {/* A whole page load, not a client navigation: offline, the local
            workspace is served from the service worker's cache as a page. */}
        {/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
        <a
          href="/local"
          className="w-full rounded-md border border-line-control px-4 py-2 text-sm font-medium text-ink-strong hover:bg-zinc-100 dark:hover:bg-zinc-900"
        >
          Open the local workspace
        </a>
      </div>
    </div>
  );
}
