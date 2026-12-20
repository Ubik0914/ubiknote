"use client";

import { usePathname, useSearchParams } from "next/navigation";
import { useState } from "react";

import { LocalNote } from "@/components/local/local-note";
import { NavTransition } from "@/components/nav-transition";
import { HomeScreen } from "@/components/home/home-screen";
import { localDraftFromQuery, type LocalDraft } from "@/lib/workspace/local-draft";
import { joinPathSegments, safeRepoPath } from "@/lib/workspace/path";
import { LOCAL_BRANCH, LOCAL_OWNER, LOCAL_REPO } from "@/lib/workspace/workspace-ref";

const NOTE_PREFIX = "/local/note/";

/**
 * Every /local page at once, chosen from the address in the browser.
 *
 * The local workspace's pages are server routes like any other, but all they
 * do on the server is pass the address along: the notes are in this browser.
 * So without a network one saved page can stand in for all of them — the
 * service worker (public/sw.js) answers any /local address it cannot fetch
 * with the page this renders on (app/local/offline), and this draws whichever
 * page the address names.
 *
 * It renders inside LocalWorkspaceShell, which shows nothing but "Loading…"
 * until the browser has found its store, on the server and on the first
 * client render alike. So the saved HTML hydrates the same whatever address it
 * is opened at, and this runs only after that, with the real address.
 */
export function LocalOfflineRoute() {
  const pathname = usePathname();
  if (pathname === "/local/notes") {
    return (
      <NavTransition>
        <HomeScreen owner={LOCAL_OWNER} repo={LOCAL_REPO} gitRef={LOCAL_BRANCH} />
      </NavTransition>
    );
  }
  if (pathname === "/local/new") return <OfflineDraft />;
  if (pathname.startsWith(NOTE_PREFIX)) {
    const path = safeRepoPath(joinPathSegments(pathname.slice(NOTE_PREFIX.length).split("/")));
    if (!path) {
      return (
        <div className="flex flex-1 items-center justify-center p-8">
          <p className="text-sm text-ink-dim">This note path is invalid.</p>
        </div>
      );
    }
    return <LocalNote key={path} path={path} />;
  }
  // The root: WorkspaceShell draws the file list in place of a blank child.
  return <div className="flex flex-1" />;
}

function OfflineDraft() {
  const searchParams = useSearchParams();
  // Decided once: the inbox name carries a timestamp, and a draft whose name
  // changed on every render would be a different draft each time.
  const [draft] = useState<LocalDraft>(() =>
    localDraftFromQuery(Object.fromEntries(searchParams.entries())),
  );
  return (
    <LocalNote path={draft.path} isDraft inbox={draft.inbox} template={draft.template} seedType={draft.type} />
  );
}
