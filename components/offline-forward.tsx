"use client";

import { useEffect, useState } from "react";

import { readLastWorkspace } from "@/lib/workspace/last-workspace";
import { capabilitiesFor } from "@/lib/workspace/backend";
import { noteHref, workspaceRootHref } from "@/lib/workspace/workspace-ref";

/**
 * The offline page's part that knows where you were.
 *
 * The service worker (public/sw.js) serves this page in place of any address
 * it cannot fetch and has no saved page for — including "/", which online is
 * a server redirect to the workspace you were last in. Offline there is no
 * server to decide that, so this does it from the same record in this
 * browser: "/" goes on to that workspace, where the service worker does have
 * a page to show. Anywhere else it only offers the way in.
 */
export function OfflineForward() {
  const [target, setTarget] = useState<string | null>(null);

  useEffect(() => {
    const last = readLastWorkspace();
    const href = last
      ? last.notePath
        ? noteHref(last.owner, last.repo, last.notePath)
        : workspaceRootHref(last.owner, last.repo)
      : "/local";
    if (window.location.pathname === "/" && last) {
      window.location.replace(href);
      return;
    }
    // A workspace on a backend that needs the network is the one worth
    // retrying; one that opens offline is simply /local.
    // eslint-disable-next-line react-hooks/set-state-in-effect -- read from localStorage, which the server render cannot see
    setTarget(last && !capabilitiesFor(last.owner, last.repo).offline ? href : "/local");
  }, []);

  if (!target) return null;
  return (
    <a
      href={target}
      className="w-full rounded-md border border-line-control px-4 py-2 text-sm font-medium text-ink-strong hover:bg-zinc-100 dark:hover:bg-zinc-900"
    >
      {target === "/local" ? "Open the local workspace" : "Open your last workspace"}
    </a>
  );
}
