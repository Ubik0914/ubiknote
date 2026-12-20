"use client";

import Link from "next/link";
import { useEffect, useMemo, useState, type MutableRefObject } from "react";

import { FileTree, type TreeControls } from "@/components/file-tree";
import type { FolderIconStyle } from "@/lib/workspace/settings-types";
import { PlusIcon } from "@/components/file-tree-icons";
import { NewRepoDialog } from "@/components/new-repo-button";
import { ChevronLeftIcon, GitHubIcon } from "@/components/workspace-icons";
import type { PerformOperation } from "@/components/workspace-operations";
import type { TreeNode } from "@/lib/workspace/tree";
import { storageKey } from "@/lib/branding";
import { backendFor } from "@/lib/workspace/backend";

// The sidebar's file view has two parts:
//   - Files: the file tree of the repository currently open (from the URL).
//   - Repository: every repo the user can open, as a switcher. Selecting one
//     navigates into it, and the Files tree above becomes that repo's tree.
// This replaces the standalone Repositories page — you switch workspaces here
// without leaving the note you're in until you pick another repo.
const REPO_SECTION_OPEN_KEY = storageKey("repoSectionOpen");

export type RepoRow = {
  owner: string;
  repo: string;
  fullName: string;
  private: boolean;
  /**
   * Whether the GitHub App is installed on it. Opening one it isn't answers
   * 403, so the row says so up front instead of letting the click find out.
   * `undefined` = the installation list couldn't be read, so unknown — which
   * renders as an ordinary row rather than as a warning we can't stand behind.
   */
  connected?: boolean;
};

type Props = {
  repos: RepoRow[];
  currentOwner: string;
  currentRepo: string;
  currentGitRef: string;
  currentNodes: TreeNode[];
  showDotDirs?: boolean;
  showClaudeMd?: boolean;
  showImages?: boolean;
  showHtml?: boolean;
  folderIcon?: FolderIconStyle;
  performOperation: PerformOperation;
  onNavigate?: () => void;
  newNoteRef?: MutableRefObject<
    ((templatePath?: string, intoDir?: string) => void) | null
  >;
  /** Save-path settings, forwarded to the tree (Settings → Files). */
  noteFolder?: string;
  defaultTemplate?: string;
  archiveFolder?: string;
  newFolderRef?: MutableRefObject<((intoDir?: string) => void) | null>;
  /** A folder row's "+": open the creation sheet for that folder. */
  onCompose?: (dir: string) => void;
  controlsRef?: MutableRefObject<TreeControls | null>;
  onAnyOpenChange?: (anyOpen: boolean) => void;
  /** Hide write affordances (context menu, drag) for read-only viewers. */
  readOnly?: boolean;
};

export function RepositoriesTree({
  repos,
  currentOwner,
  currentRepo,
  currentGitRef,
  currentNodes,
  showDotDirs = false,
  showClaudeMd = false,
  showImages = false,
  showHtml = true,
  folderIcon = "folder",
  performOperation,
  onNavigate,
  newNoteRef,
  noteFolder,
  defaultTemplate,
  archiveFolder,
  newFolderRef,
  onCompose,
  controlsRef,
  onAnyOpenChange,
  readOnly = false,
}: Props) {
  const currentFullName = `${currentOwner}/${currentRepo}`;

  // Always include the open repo, even if the list failed to load or doesn't
  // contain it (e.g. a freshly created repo not yet in the cached listing).
  const list = useMemo(() => {
    if (repos.some((r) => r.fullName === currentFullName)) return repos;
    return [
      {
        owner: currentOwner,
        repo: currentRepo,
        fullName: currentFullName,
        private: false,
      },
      ...repos,
    ];
  }, [repos, currentFullName, currentOwner, currentRepo]);

  // The Repository switcher is collapsed by default — click the header to
  // expand it. The choice persists so it doesn't re-collapse on every
  // navigation.
  const [repoOpen, setRepoOpen] = useState(false);
  // The "+" after the last repository — opens the same create-repository
  // dialog as the welcome screen's New repository button.
  const [creatingRepo, setCreatingRepo] = useState(false);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- hydrate the persisted open state on mount
    setRepoOpen(localStorage.getItem(REPO_SECTION_OPEN_KEY) === "1");
  }, []);
  const toggleRepoOpen = () => {
    setRepoOpen((prev) => {
      const next = !prev;
      try {
        localStorage.setItem(REPO_SECTION_OPEN_KEY, next ? "1" : "0");
      } catch {
        /* ignore quota / disabled storage */
      }
      return next;
    });
  };

  return (
    <div>
      {/* Files — the currently-open repository's tree. */}
      <FileTree
        nodes={currentNodes}
        owner={currentOwner}
        repo={currentRepo}
        gitRef={currentGitRef}
        showDotDirs={showDotDirs}
        showClaudeMd={showClaudeMd}
        showImages={showImages}
        showHtml={showHtml}
        folderIcon={folderIcon}
        performOperation={performOperation}
        onNavigate={onNavigate}
        newNoteRef={newNoteRef}
        noteFolder={noteFolder}
        defaultTemplate={defaultTemplate}
        archiveFolder={archiveFolder}
        newFolderRef={newFolderRef}
        onCompose={onCompose}
        controlsRef={controlsRef}
        onAnyOpenChange={onAnyOpenChange}
        readOnly={readOnly}
      />

      {/* Repository — switch which repo the Files tree shows. Collapsed by
          default; the header toggles it. Not on the browser-only workspace:
          it has no repositories, and the one row it would list is a link to
          a GitHub workspace that does not exist. The workspace switcher
          (profile-switcher.tsx) is how you leave it. */}
      {backendFor(currentOwner, currentRepo).id !== "local" && (
      <div className="mt-4 border-t border-line-subtle/70 pt-2">
        <div className="flex items-center">
          <button
            type="button"
            onClick={toggleRepoOpen}
            aria-expanded={repoOpen}
            className="flex min-w-0 flex-1 items-center gap-1 rounded-md px-3 py-1.5 touch:min-h-11 text-[11px] font-semibold uppercase tracking-wide text-ink-hint transition-colors hover:bg-fill/60"
          >
            <ChevronLeftIcon
              className={`h-3 w-3 shrink-0 transition-transform ${
                repoOpen ? "-rotate-90" : "rotate-180"
              }`}
            />
            Repository
          </button>
        </div>
        {repoOpen && (
          <ul className="px-1.5">
          {list.map((r) => {
            const active = r.fullName === currentFullName;
            const href = `/workspace/${encodeURIComponent(r.owner)}/${encodeURIComponent(r.repo)}`;
            return (
              <li key={r.fullName}>
                <Link
                  href={href}
                  onClick={onNavigate}
                  aria-current={active ? "true" : undefined}
                  title={r.fullName}
                  className={[
                    "group flex w-full items-center gap-1.5 rounded-md px-2 py-2 md:py-1.5 transition-colors",
                    active
                      ? "bg-blue-100/70 font-semibold text-blue-900 dark:bg-blue-900/40 dark:text-blue-100"
                      : "text-ink-secondary hover:bg-fill/60",
                  ].join(" ")}
                >
                  <GitHubIcon />
                  <span className="min-w-0 flex-1 truncate text-sm">
                    {r.fullName}
                  </span>
                  {/* Still a link, not a disabled row: the 403 it leads to is
                      the page that explains how to grant access, which is the
                      next thing you want. The badge is so that is a decision
                      rather than a surprise. */}
                  {r.connected === false && (
                    <span
                      title="The GitHub App isn't installed on this repository yet"
                      className="shrink-0 rounded bg-amber-100 px-1 py-0.5 text-[10px] uppercase tracking-wide text-amber-700 dark:bg-amber-950/60 dark:text-amber-400"
                    >
                      not connected
                    </span>
                  )}
                  {r.private && (
                    <span className="shrink-0 rounded bg-fill px-1 py-0.5 text-[10px] uppercase tracking-wide text-ink-muted">
                      private
                    </span>
                  )}
                </Link>
              </li>
            );
          })}
          {/* A new repository, the same way the file tree takes a new page:
              a bar the list's width after its last row, the "+" in the
              middle. */}
          <li>
            <button
              type="button"
              title="New repository"
              aria-label="Create a new repository"
              onClick={() => setCreatingRepo(true)}
              className="wsd-repo-add -mx-1.5 mt-1 flex w-[calc(100%+0.75rem)] items-center justify-center rounded-lg border border-line-strong/80 py-3 text-ink-faint transition-[background-color,border-color,color,scale] hover:border-zinc-400/70 hover:bg-zinc-200/40 hover:text-ink-label active:scale-[0.98] md:py-1 md:touch:min-h-11 dark:hover:border-zinc-500 dark:hover:bg-zinc-800/50 [&_svg]:h-4 [&_svg]:w-4"
            >
              <PlusIcon />
            </button>
          </li>
          </ul>
        )}
      </div>
      )}

      {creatingRepo && (
        <NewRepoDialog
          onClose={() => setCreatingRepo(false)}
          onCreated={(repo) => {
            setCreatingRepo(false);
            // Full page reload (not a soft navigation): GitHub needs a moment
            // to surface a freshly created repo to the App installation, so a
            // hard load avoids landing on stale tree/access data.
            window.location.href = `/workspace/${encodeURIComponent(
              repo.owner.login,
            )}/${encodeURIComponent(repo.name)}`;
          }}
        />
      )}
    </div>
  );
}
