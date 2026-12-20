// The browser-only workspace at `/local` as a workspace backend (#467).
//
// Notes live on this device, in IndexedDB or a linked folder
// (lib/workspace/local-store.ts). No server, so nothing that needs one: every
// `false` capability below is a feature that is absent rather than broken —
// the UI hides the affordance instead of offering something that would fail.

import { fontMime, isWorkspaceFontPath } from "@/lib/workspace/workspace-fonts";
import { JournalRevertError, isJournalId, journaled, revertJournal } from "@/lib/workspace/local-journal";
import { dayKey, readLocalActivity, recordLocalWrite } from "@/lib/workspace/home-store";
import { writeLocalWorkspaceConfig } from "@/lib/workspace/local-config";
import {
  deleteDir,
  deleteFile,
  fileExists,
  getBackendInfo,
  getFile,
  listFiles,
  listPaths,
  moveDir,
  putFile,
  putMedia,
} from "@/lib/workspace/local-store";
import { localMediaUrl } from "@/lib/workspace/local-media";
import { storeProtocolClient } from "@/lib/protocols/client";
import { localProtocolStore } from "@/lib/protocols/local-store";
import { mediaKind, mediaMime } from "@/lib/workspace/media";
import { rewriteWikiLinks } from "@/lib/workspace/rename";
import { isLocalWorkspace } from "@/lib/workspace/workspace-ref";
import {
  BatchApiError,
  type SaveNoteError,
  type BatchOp,
  type WorkspaceBackend,
} from "@/lib/workspace/backend-types";

// A cheap content fingerprint used as the local "blob SHA". NoteView only uses
// it to detect concurrent remote edits; the single-browser local workspace has
// none, but returning a stable per-content token keeps the optimistic-save
// path happy.
function localSha(content: string): string {
  let h = 5381;
  for (let i = 0; i < content.length; i += 1) {
    h = ((h << 5) + h + content.charCodeAt(i)) | 0;
  }
  return `local-${(h >>> 0).toString(16)}`;
}

/** Logs a note write for the home's activity graph and counts (Markdown only). */
function noteWrite(path: string, created: boolean): void {
  if (/\.(md|markdown)$/i.test(path)) recordLocalWrite(path, created);
}

/**
 * Rewrite `[[wiki links]]` across every local note so links that pointed at
 * `oldPath` now point at `newPath`. `snapshot` is the path list *before* the
 * move (so basename/path links still resolve to `oldPath`). Returns how many
 * notes were changed — mirrors the GitHub rename endpoint's `updatedLinks`.
 */
async function rewriteLinks(oldPath: string, newPath: string, snapshot: string[]): Promise<number> {
  const files = await listFiles();
  let changed = 0;
  for (const f of files) {
    if (f.path === newPath) continue; // the moved note itself
    const updated = rewriteWikiLinks(f.content, oldPath, newPath, snapshot);
    if (updated !== null) {
      await putFile(f.path, updated);
      changed += 1;
    }
  }
  return changed;
}

/** Move one note, preserving content; overwrites only when `overwrite` is set. */
async function moveNote(oldPath: string, newPath: string, overwrite: boolean): Promise<number> {
  if (oldPath === newPath) return 0;
  if (!overwrite && (await fileExists(newPath))) {
    throw new BatchApiError(`A file already exists at ${newPath}`, 409);
  }
  const snapshot = await listPaths();
  const content = (await getFile(oldPath)) ?? "";
  await putFile(newPath, content);
  await deleteFile(oldPath);
  return rewriteLinks(oldPath, newPath, snapshot);
}

async function runBatch(operations: BatchOp[], overwrite: boolean): Promise<void> {
  for (const op of operations) {
    switch (op.kind) {
      case "put": {
        const existed = await fileExists(op.path);
        if (op.ifAbsent && !overwrite && existed) {
          throw new BatchApiError(`A file already exists at ${op.path}`, 409);
        }
        await putFile(op.path, op.content);
        noteWrite(op.path, !existed);
        break;
      }
      case "delete":
        await deleteFile(op.path);
        break;
      case "move":
        await moveNote(op.oldPath, op.newPath, overwrite);
        break;
      case "move-dir":
        await moveDir(op.oldPath, op.newPath);
        break;
      case "delete-dir":
        await deleteDir(op.path);
        break;
    }
  }
}

export const localBackend: WorkspaceBackend = {
  id: "local",
  matches: isLocalWorkspace,
  capabilities: {
    // No commits, but deletes, moves and renames are recorded on this tab and
    // can be taken back (lib/workspace/local-journal.ts, #880).
    undo: true,
    // Attachments are kept in this store too (putMedia), and drawn from it.
    assets: true,
    // Files have an updatedAt, but no commits, so no "recently updated (commit)".
    commitHistory: false,
    // Full-text search is server-backed; ⌘K file search still works here.
    fullTextSearch: false,
    // Settings are kept in this store, on this device, and go no further.
    remoteSettings: false,
    // The Agent tab proxies through the server, which needs a session.
    agent: false,
    // Nobody else can reach this device's store, so sharing means nothing.
    sharing: false,
    // Everything is on this device.
    offline: true,
  },
  noteList: "store",

  // A path nothing serves: the renderer turns it into a blob of the stored
  // bytes (lib/workspace/local-media.ts, components/media-embed.tsx).
  // Fonts added in Settings are bytes in the same store as attachments.
  assetUrl: (_owner, _repo, _ref, path) =>
    mediaKind(path) || isWorkspaceFontPath(path) ? localMediaUrl(path) : null,
  webUrl: () => null,
  // Written straight to this device: bounded only so one paste cannot fill
  // the browser's storage quota by accident.
  maxAttachmentBytes: 100 * 1024 * 1024,
  // The linked folder's name; browser storage has none.
  workspaceName: () => {
    const info = getBackendInfo();
    return info.kind === "fs" ? info.folderName : null;
  },

  // The service itself, run in this browser against the same store the notes use.
  protocols: () => storeProtocolClient(localProtocolStore()),

  async readFile(_target, path) {
    const content = await getFile(path);
    if (content === null) throw new BatchApiError(`"${path}" not found`, 404);
    return { content };
  },

  // No second writer, so there is nothing to poll for: the caller never arms
  // the freshness timer.
  readVersion: async () => null,

  async deleteFile(_target, path) {
    const { id } = await journaled({ paths: [path], dirs: [] }, () => deleteFile(path));
    return id ? { commitSha: id } : {};
  },

  // Takes back a delete, move or rename this tab recorded.
  async revert(_target, commitSha) {
    if (!isJournalId(commitSha)) return;
    try {
      await revertJournal(commitSha);
    } catch (err) {
      if (err instanceof JournalRevertError) throw new BatchApiError(err.message, 409);
      throw err;
    }
  },

  async batch(_target, _message, operations, overwrite) {
    const scope = {
      paths: operations.flatMap((op) =>
        op.kind === "move" ? [op.oldPath, op.newPath] : op.kind === "put" || op.kind === "delete" ? [op.path] : [],
      ),
      dirs: operations.flatMap((op) =>
        op.kind === "move-dir" ? [op.oldPath, op.newPath] : op.kind === "delete-dir" ? [op.path] : [],
      ),
    };
    const { id } = await journaled(scope, () => runBatch(operations, overwrite));
    // Nothing is protected locally, so nothing is ever skipped.
    return id ? { commitSha: id } : {};
  },

  async renameNote(_target, oldPath, newPath, _message, overwrite) {
    if (!overwrite && (await fileExists(newPath))) {
      throw new BatchApiError(`A file already exists at ${newPath}`, 409);
    }
    const { result, id } = await journaled({ paths: [oldPath, newPath], dirs: [] }, async () => {
      const snapshot = await listPaths();
      const content = (await getFile(oldPath)) ?? "";
      await putFile(newPath, content);
      await deleteFile(oldPath);
      return rewriteLinks(oldPath, newPath, snapshot);
    });
    return id ? { updatedLinks: result, commitSha: id } : { updatedLinks: result };
  },


  async createNote({ path, content }) {
    if (await fileExists(path)) throw { status: 409 } as SaveNoteError;
    await putFile(path, content);
    noteWrite(path, true);
    return { sha: localSha(content) };
  },

  // Single browser, no concurrent writers — `expectedSha` isn't enforced. No
  // history to amend either: every save is just the current state.
  async updateNote({ path, content }) {
    await putFile(path, content);
    noteWrite(path, false);
    return { sha: localSha(content) };
  },

  async saveNoteAs({ oldPath, newPath, content }) {
    if (newPath !== oldPath && (await fileExists(newPath))) {
      throw { status: 409 } as SaveNoteError;
    }
    const snapshot = await listPaths();
    await putFile(newPath, content);
    if (newPath !== oldPath) await deleteFile(oldPath);
    const updatedLinks = await rewriteLinks(oldPath, newPath, snapshot);
    noteWrite(newPath, false);
    return { sha: localSha(content), updatedLinks };
  },

  // The same contract as the GitHub upload — a path and Base64 bytes — written
  // into this device's store instead of a repository. Create-only, like it.
  async uploadAsset(_target, path, contentBase64) {
    const mime = mediaMime(path) ?? (isWorkspaceFontPath(path) ? fontMime(path) : null);
    if (!mime) throw new BatchApiError("This kind of file can't be attached.", 400);
    if ((await listPaths()).includes(path)) throw new BatchApiError(`"${path}" already exists.`, 409);
    const binary = atob(contentBase64.replace(/^data:[^,]*,/, ""));
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    await putMedia(path, new Blob([bytes], { type: mime }));
    noteWrite(path, true);
  },

  // The same three files a repository would hold, written into this store
  // (lib/workspace/local-config.ts) — not localStorage, which is shared with
  // every other workspace and lost its values to whichever was opened next.
  async saveSettings(_target, settings, keybindings) {
    await writeLocalWorkspaceConfig(settings, keybindings);
  },

  // No commits here, but every file carries the time of its last write:
  // "recently updated" sorts by that (#881).
  async recentFiles() {
    const out: Record<string, string> = {};
    for (const f of await listFiles()) {
      if (f.updatedAt) out[f.path] = new Date(f.updatedAt).toISOString();
    }
    return out;
  },
  noteHistory: async () => [],

  // The store dates each file's last write; creations are only counted, per
  // day, from the log this backend keeps (lib/workspace/home-store.ts).
  async noteDates() {
    const updated: Record<string, number> = {};
    for (const f of await listFiles()) updated[f.path] = f.updatedAt;
    return { updated, created: null, createdPerDay: readLocalActivity().created, since: null };
  },

  // The log of writes, and — for the days before the log began — each
  // file's last write, which is the most the store itself remembers.
  async activity() {
    const { written } = readLocalActivity();
    const first = Object.keys(written).sort()[0];
    const days: Record<string, number> = { ...written };
    for (const f of await listFiles()) {
      if (!/\.(md|markdown)$/i.test(f.path)) continue;
      const key = dayKey(f.updatedAt);
      if (first && key >= first) continue;
      days[key] = (days[key] ?? 0) + 1;
    }
    return { days, truncated: false };
  },
};
