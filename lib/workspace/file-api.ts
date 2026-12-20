// The network boundary for a workspace's files — extracted from
// components/file-tree.tsx (#168), and since #467 a dispatcher: each call finds
// the workspace's backend (lib/workspace/backend.ts) and asks it. Components
// never name a backend or a route; they call these.
//
// A GitHub backend expires the session on a 401 and surfaces the server's
// error message. UI orchestration (overwrite-confirm prompts, toasts) stays in
// the component; this module is just the boundary.

import { backendFor } from "@/lib/workspace/backend";
import {
  BatchApiError,
  type Activity,
  type BatchOp,
  type BatchResult,
  type NoteDates,
  type NoteVersion,
  type ReadFileResult,
  type RenameResult,
} from "@/lib/workspace/backend-types";
import { changesFromBatch, trackTreeChange } from "@/lib/workspace/optimistic-tree";

export { BatchApiError };
export type { Activity, BatchOp, BatchResult, NoteDates, NoteVersion, RenameResult };

export function isConflict(err: unknown): boolean {
  return err instanceof BatchApiError && err.status === 409;
}

/**
 * Reads one note's raw content *and* the blob SHA it currently sits at. The
 * SHA is what lets a caller retry a rejected save while still guarded (see
 * NoteView's conflict reconciliation); a backend with no concurrent writers
 * returns none.
 */
export async function apiReadFile(
  owner: string,
  repo: string,
  branch: string,
  path: string,
): Promise<ReadFileResult> {
  return backendFor(owner, repo).readFile({ owner, repo, branch }, path);
}

/**
 * Which version of a note the backend holds, without fetching the note.
 *
 * For the open note's freshness poll, whose only question is whether the
 * version moved (components/use-note-freshness.ts). Answers null when it
 * cannot be determined — missing file, failed request, a backend with no
 * versions — and null is never treated as a change, so a poll that cannot get
 * an answer leaves the screen alone.
 */
export async function apiReadVersion(
  owner: string,
  repo: string,
  branch: string,
  path: string,
): Promise<string | null> {
  return backendFor(owner, repo).readVersion({ owner, repo, branch }, path);
}

/** Reads one note's raw content. Sugar over {@link apiReadFile}. */
export async function apiGetFile(
  owner: string,
  repo: string,
  branch: string,
  path: string,
): Promise<string> {
  return (await apiReadFile(owner, repo, branch, path)).content;
}

/** Undo an operation by reverting the commit it made. */
export async function apiRevert(owner: string, repo: string, branch: string, commitSha: string) {
  return backendFor(owner, repo).revert({ owner, repo, branch }, commitSha);
}

/** Commit a batch of file operations. Shown in the tree before it lands (lib/workspace/optimistic-tree.ts). */
export async function apiBatch(
  owner: string,
  repo: string,
  branch: string,
  message: string,
  operations: BatchOp[],
  opts?: { overwrite?: boolean },
): Promise<BatchResult | undefined> {
  if (operations.length === 0) return undefined;
  return trackTreeChange(owner, repo, changesFromBatch(operations), () =>
    backendFor(owner, repo).batch(
      { owner, repo, branch },
      message,
      operations,
      opts?.overwrite === true,
    ),
  );
}

/** Delete one file. Shown in the tree before it lands (lib/workspace/optimistic-tree.ts). */
export async function apiDelete(
  owner: string,
  repo: string,
  branch: string,
  path: string,
): Promise<{ commitSha?: string }> {
  return trackTreeChange(owner, repo, [{ kind: "remove", path }], () =>
    backendFor(owner, repo).deleteFile({ owner, repo, branch }, path),
  );
}

/** Rename a note, rewriting the wiki links that point at it. Shown in the tree before it lands (lib/workspace/optimistic-tree.ts). */
export async function apiRenameNote(
  owner: string,
  repo: string,
  branch: string,
  oldPath: string,
  newPath: string,
  message: string,
  opts?: { overwrite?: boolean },
): Promise<RenameResult> {
  return trackTreeChange(
    owner,
    repo,
    oldPath === newPath ? [] : [{ kind: "move", from: oldPath, to: newPath }],
    () =>
      backendFor(owner, repo).renameNote(
        { owner, repo, branch },
        oldPath,
        newPath,
        message,
        opts?.overwrite === true,
      ),
  );
}

/**
 * Store an image at `path`, never over an existing file. Throws a
 * {@link BatchApiError}; on a GitHub workspace a 401 has already sent the
 * browser to sign in again, so the caller only has to stop.
 */
export async function apiUploadAsset(
  owner: string,
  repo: string,
  branch: string,
  path: string,
  contentBase64: string,
): Promise<void> {
  return backendFor(owner, repo).uploadAsset({ owner, repo, branch }, path, contentBase64);
}

/** Persist the workspace's settings and keybindings wherever its backend keeps them. */
export async function apiSaveWorkspaceSettings(
  owner: string,
  repo: string,
  branch: string,
  settings: Record<string, unknown>,
  keybindings: unknown,
): Promise<void> {
  return backendFor(owner, repo).saveSettings({ owner, repo, branch }, settings, keybindings);
}

/** Each file's last-commit time, for "recently updated" sorting. */
export async function apiRecentFiles(
  owner: string,
  repo: string,
  signal?: AbortSignal,
): Promise<Record<string, string>> {
  return backendFor(owner, repo).recentFiles(owner, repo, signal);
}

/** The commits that changed one note, newest first. */
export async function apiNoteHistory(
  owner: string,
  repo: string,
  branch: string,
  path: string,
  limit: number,
): Promise<NoteVersion[]> {
  return backendFor(owner, repo).noteHistory({ owner, repo, branch }, path, limit);
}

/** The URL an image embed's `src` points at, or null when the backend has no assets. */
export function assetUrl(owner: string, repo: string, ref: string, path: string): string | null {
  return backendFor(owner, repo).assetUrl(owner, repo, ref, path);
}

/** When notes were updated and created, as far as the workspace's backend knows. */
export async function apiNoteDates(
  owner: string,
  repo: string,
  signal?: AbortSignal,
): Promise<NoteDates> {
  return backendFor(owner, repo).noteDates(owner, repo, signal);
}

/** A year of writes by local day, or null when the backend keeps no record. */
export async function apiActivity(
  owner: string,
  repo: string,
  branch: string,
  signal?: AbortSignal,
): Promise<Activity | null> {
  return backendFor(owner, repo).activity({ owner, repo, branch }, signal);
}
