// Save note calls: draft creation, in-place updates, and renames. Each returns
// the backend's response or throws a SaveNoteError. The caller is responsible
// for state management and side effects (toasts, redirects, snapshot updates).
//
// Since #467 these only find the workspace's backend (lib/workspace/backend.ts)
// and call it, which is why the GitHub and local workspaces answer in the same
// shape.

import { backendFor } from "@/lib/workspace/backend";
import type {
  CreateNoteArgs,
  SaveNoteAsArgs,
  SaveNoteError,
  SaveNoteResponse,
  UpdateNoteArgs,
} from "@/lib/workspace/backend-types";
import { trackTreeChange } from "@/lib/workspace/optimistic-tree";

export type { SaveNoteError, SaveNoteResponse };

/** Save a note in place. */
export async function updateNote(args: UpdateNoteArgs): Promise<SaveNoteResponse> {
  return backendFor(args.owner, args.repo).updateNote(args);
}

/** Create a note (never over an existing one). Shown in the tree before it lands (lib/workspace/optimistic-tree.ts). */
export async function saveDraft(args: CreateNoteArgs): Promise<SaveNoteResponse> {
  return trackTreeChange(args.owner, args.repo, [{ kind: "add", path: args.path }], () =>
    backendFor(args.owner, args.repo).createNote(args),
  );
}

/** Save a note under a new name. Shown in the tree before it lands (lib/workspace/optimistic-tree.ts). */
export async function renameNote(args: SaveNoteAsArgs): Promise<SaveNoteResponse> {
  return trackTreeChange(
    args.owner,
    args.repo,
    args.oldPath === args.newPath ? [] : [{ kind: "move", from: args.oldPath, to: args.newPath }],
    () => backendFor(args.owner, args.repo).saveNoteAs(args),
  );
}
