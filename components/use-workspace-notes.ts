"use client";

// Every note in the workspace, with its content, for a view that wants to show
// all of them at once (the Notes screen).
//
// Neither backend is asked for anything new here. The GitHub workspace already
// keeps a content index in IndexedDB for workspace search — path, blob SHA and
// text for every Markdown note — and this watches it, so a board of card
// excerpts costs no GitHub requests of its own. The local workspace's store is
// the content, so it is simply read.

import { useEffect, useMemo, useState } from "react";

import { useRefreshOnFocus } from "@/components/use-refresh-on-focus";
import { backendFor } from "@/lib/workspace/backend";
import { subscribe } from "@/lib/workspace/events";
import { listFiles } from "@/lib/workspace/local-store";
import {
  ensureSearchIndex,
  subscribeSearchIndex,
  type SearchIndexState,
} from "@/lib/workspace/search-index";

export type WorkspaceNote = {
  path: string;
  content: string;
  /** Last-write time, when the backend knows one (the local store does). */
  updatedAt?: number;
};

export type WorkspaceNotesState = {
  /** The notes, or null while there is nothing to show yet. */
  notes: WorkspaceNote[] | null;
  loading: boolean;
  error: string | null;
  /** The workspace is larger than the index is allowed to cover. */
  truncated: boolean;
};

const EMPTY: WorkspaceNotesState = {
  notes: null,
  loading: false,
  error: null,
  truncated: false,
};

/** Watches the GitHub workspace's search index, warming it on mount. */
function useIndexedNotes(
  owner: string,
  repo: string,
  gitRef: string,
  enabled: boolean,
  onUnauthorized?: () => void,
  refreshOnFocus = true,
): WorkspaceNotesState {
  const [index, setIndex] = useState<SearchIndexState>(() => ({
    documents: null,
    loading: false,
    error: null,
    truncated: false,
    fresh: false,
  }));

  useEffect(() => {
    if (!enabled) return;
    return subscribeSearchIndex(owner, repo, gitRef, setIndex);
  }, [enabled, owner, repo, gitRef]);

  useEffect(() => {
    if (!enabled) return;
    void ensureSearchIndex(owner, repo, gitRef, { onUnauthorized });
    // onUnauthorized is a stable module function at every call site; depending
    // on it would re-run this check on each render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabled, owner, repo, gitRef]);

  // The board reads this index rather than the server, so the shell's refresh
  // on return does not reach it. `force` because the point of the gesture is
  // "I am back, is this still true" — otherwise a check made minutes ago, from
  // before the absence, would answer for it.
  useRefreshOnFocus(
    () => {
      void ensureSearchIndex(owner, repo, gitRef, { force: true, onUnauthorized });
    },
    { enabled: enabled && refreshOnFocus },
  );

  return useMemo(
    () => ({
      notes: index.documents
        ? index.documents.map((d) => ({ path: d.path, content: d.content }))
        : null,
      loading: index.loading,
      error: index.error,
      truncated: index.truncated,
    }),
    [index],
  );
}

/** Reads the local store, and re-reads it after any mutation. */
function useLocalNotes(enabled: boolean): WorkspaceNotesState {
  const [state, setState] = useState<WorkspaceNotesState>(EMPTY);

  useEffect(() => {
    if (!enabled) return;
    let live = true;
    const read = () => {
      setState((s) => ({ ...s, loading: true }));
      listFiles()
        .then((files) => {
          if (!live) return;
          setState({
            notes: files
              .filter((f) => /\.(md|markdown)$/i.test(f.path))
              .map((f) => ({
                path: f.path,
                content: f.content,
                updatedAt: f.updatedAt,
              })),
            loading: false,
            error: null,
            truncated: false,
          });
        })
        .catch((e: unknown) => {
          if (!live) return;
          setState((s) => ({
            ...s,
            loading: false,
            error: e instanceof Error ? e.message : "Failed to read this workspace",
          }));
        });
    };
    read();
    // The local workspace has no server refresh to fall back on, so a save,
    // rename or delete anywhere in the app is announced on this event.
    const off = subscribe("store-changed", read);
    return () => {
      live = false;
      off();
    };
  }, [enabled]);

  return state;
}

/**
 * Every Markdown note in the workspace, whichever backend it is on.
 *
 * Both hooks below are called every render — React requires it — and each
 * no-ops when it is not the one answering for this workspace.
 */
export function useWorkspaceNotes(
  owner: string,
  repo: string,
  gitRef: string,
  onUnauthorized?: () => void,
  /**
   * `active: false` holds it off entirely (a palette that is closed reads
   * nothing). `refreshOnFocus: false` skips the forced re-check on returning
   * to the tab, for a caller that only needs what is there.
   */
  options: { active?: boolean; refreshOnFocus?: boolean } = {},
): WorkspaceNotesState {
  const source = backendFor(owner, repo).noteList;
  const active = options.active ?? true;

  const fromIndex = useIndexedNotes(
    owner,
    repo,
    gitRef,
    active && source === "index",
    onUnauthorized,
    options.refreshOnFocus ?? true,
  );
  const fromStore = useLocalNotes(active && source === "store");

  if (source === "store") return fromStore;
  if (source === "index") return fromIndex;
  return {
    ...EMPTY,
    notes: [],
    error: "Listing every note isn't available in this workspace.",
  };
}
