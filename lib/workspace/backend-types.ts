// The contract a storage backend satisfies (#467).
//
// Everything a component does to a workspace's files goes through
// lib/workspace/file-api.ts and lib/workspace/save-note.ts, and those two
// modules do nothing but find the workspace's backend (lib/workspace/backend.ts)
// and call it. So a backend is one object implementing the type below: a
// GitHub repository (backend-github.ts), the browser-only store
// (backend-local.ts), and whatever a fork adds — GitLab, Gitea, WebDAV, its own
// API — as one more file and one more line in the registry.
//
// The shapes here are the ones the two existing backends already answered
// with, so no caller changed when the branches became objects.

/**
 * What a backend supports.
 *
 * Every flag here replaced an `isLocalWorkspace()` check in a component, which
 * is why they read as UI questions: each gates an affordance that would
 * otherwise dangle — a button that 401s, a sort order with nothing to sort by.
 *
 * They are deliberately separate flags rather than one "is remote" bit. For
 * today's two backends several move together, but they are independent facts:
 * an object-storage backend would have `assets` without `commitHistory`, and a
 * read-only mirror would have `fullTextSearch` without `sharing`. Keeping them
 * apart is what lets a new backend answer them one at a time.
 */
import type { ProtocolClient } from "@/lib/protocols/client";

export type WorkspaceCapabilities = {
  /**
   * Mutations return a commit SHA that can be reverted, so an operation can
   * offer Undo. False when writes leave no history to revert against.
   */
  undo: boolean;
  /**
   * Binary assets can be stored and served, so image embeds and drag-and-drop
   * uploads work.
   */
  assets: boolean;
  /**
   * Files carry a last-commit timestamp, so notes can be sorted by "recently
   * updated" rather than only by name or by what this device last opened.
   */
  commitHistory: boolean;
  /** Workspace-wide full-text search is available (the Search view). */
  fullTextSearch: boolean;
  /**
   * Settings are persisted to the workspace itself, so they follow the user to
   * another device. False when they only ever live on this device.
   */
  remoteSettings: boolean;
  /** The Agent tab, which needs the signed-in server session, is available. */
  agent: boolean;
  /**
   * The workspace can be reached by someone other than this user, so sharing
   * settings (the public read-only opt-in) are meaningful.
   */
  sharing: boolean;
  /**
   * The workspace opens and saves with no network at all. A backend without
   * it keeps edits made offline in the outbox (lib/workspace/outbox.ts) and
   * reads its file list from the server render, which has to be asked again
   * after a write.
   */
  offline: boolean;
};

/** Where the full list of notes (the Notes screen, the board) comes from. */
export type NoteListSource =
  /** Read straight from the backend's own store, on this device. */
  | "store"
  /** From the workspace search index (lib/workspace/search-index.ts). */
  | "index"
  /** Not available: the screen says so instead of showing an empty list. */
  | null;

/** The workspace an operation acts on. */
export type WorkspaceTarget = { owner: string; repo: string; branch: string };

export type BatchOp =
  | { kind: "put"; path: string; content: string; ifAbsent?: boolean }
  | { kind: "delete"; path: string }
  | { kind: "move"; oldPath: string; newPath: string }
  | { kind: "move-dir"; oldPath: string; newPath: string }
  | { kind: "delete-dir"; path: string };

/** A failed operation that keeps its HTTP status so callers can branch on 409. */
export class BatchApiError extends Error {
  constructor(
    message: string,
    public status: number,
  ) {
    super(message);
    this.name = "BatchApiError";
  }
}

export type BatchResult = {
  /** SHA of the created commit; used to offer Undo. */
  commitSha?: string;
  /** Protected files a folder rename/move/delete left in place. */
  skipped?: string[];
};

export type RenameResult = {
  /** Notes whose wiki links were rewritten in the rename. */
  updatedLinks?: number;
  /** The change to revert to undo the rename, where the backend keeps one. */
  commitSha?: string;
};

export type ReadFileResult = { content: string; sha?: string; commitSha?: string };

export type SaveNoteResponse = {
  sha?: string;
  updatedLinks?: number;
  /**
   * SHA of the commit this save created, on a backend with history. The
   * caller can pass this back as `parentCommitSha` on its *next* autosave so
   * the server amends that commit instead of stacking a new one — see
   * lib/github/amend.ts.
   */
  commitSha?: string;
  /**
   * True when there was no network and the text was kept on this device to
   * be sent later (lib/workspace/outbox.ts) instead of being committed.
   */
  queued?: boolean;
};

export type SaveNoteError = {
  status: number;
  error?: string;
  /** For a `stale-base` 409: what was committed to the path since. */
  commits?: NoteVersion[];
};

/** One commit that changed a note. */
export type NoteVersion = {
  sha: string;
  message: string;
  author: string | null;
  date: string | null;
};

export type CreateNoteArgs = WorkspaceTarget & {
  path: string;
  content: string;
  message: string;
  /** Let the request outlive a page unload (save-on-leave). Best-effort. */
  keepalive?: boolean;
};

export type UpdateNoteArgs = CreateNoteArgs & {
  expectedSha?: string;
  /**
   * SHA of the commit our own previous save to this note created (this
   * session, autosave only). When set, the server amends that commit instead
   * of stacking a new one, coalescing consecutive silent autosaves into a
   * single commit. Ignored automatically the moment anything else has
   * committed to the branch since — never overwrites someone else's work.
   */
  parentCommitSha?: string;
  /**
   * SHA of the commit this buffer's text came from. The server refuses the
   * write if anything has been committed to the path since — the check the
   * blob SHA cannot make on its own, because a background re-read can hand the
   * client a current SHA while its buffer still holds older words.
   */
  baseCommitSha?: string;
};

export type SaveNoteAsArgs = WorkspaceTarget & {
  oldPath: string;
  newPath: string;
  content: string;
  message: string;
  /** Let the request outlive a page unload (save-on-leave). Best-effort. */
  keepalive?: boolean;
  /**
   * SHA of the commit our own last save of this note created. When set, the
   * server folds the rename into that commit instead of appending a second
   * one — so a rename lands at the same granularity as the body edits it
   * accompanies. Ignored automatically once anything else has committed.
   */
  parentCommitSha?: string;
};

/** What a backend knows about when its notes changed, for the workspace home. */
export type NoteDates = {
  /** Each note's last update, in ms since the epoch. */
  updated: Record<string, number>;
  /** When each note was created; null when the backend cannot say per note. */
  created: Record<string, number> | null;
  /** Notes created per local day (`YYYY-MM-DD`), where only a count is known. */
  createdPerDay: Record<string, number> | null;
  /** How far back `updated` and `created` reach; null when they cover everything. */
  since: number | null;
};

/** Writes per local day (`YYYY-MM-DD`) over the last year. */
export type Activity = {
  days: Record<string, number>;
  /** The history was longer than the backend would read; older days are short. */
  truncated: boolean;
};

/** A backend: its identity, what it can do, and the operations themselves. */
export type WorkspaceBackend = {
  /** Stable id, for diagnostics and for a caller that must name one. */
  readonly id: string;
  /** Whether this backend serves the workspace at owner/repo. */
  matches(owner: string, repo: string): boolean;
  readonly capabilities: WorkspaceCapabilities;
  readonly noteList: NoteListSource;

  /**
   * URL that serves a binary asset at `path` — the `src` a rendered image embed
   * points at. Null when `capabilities.assets` is false, which is what the
   * renderer checks before emitting an embed at all.
   */
  assetUrl(owner: string, repo: string, ref: string, path: string): string | null;
  /** The note's page on the hosting service, for "Open on …". Null if none. */
  webUrl(owner: string, repo: string, ref: string, path: string): string | null;
  /**
   * What the window title calls this workspace: the repository, the linked
   * folder. Null where it has no name of its own (browser storage), and the
   * caller says "Local workspace".
   */
  workspaceName(owner: string, repo: string): string | null;
  /**
   * The largest attachment this backend takes, in bytes. GitHub's goes up
   * through a serverless request, whose body is capped well below what the
   * repository would hold; a local store is the device's own disk.
   */
  maxAttachmentBytes: number;

  /**
   * The workspace's protocols (lib/protocols): through this app's API for a
   * repository, through the service in the browser for the local workspace.
   */
  protocols(target: WorkspaceTarget): ProtocolClient;

  readFile(target: WorkspaceTarget, path: string): Promise<ReadFileResult>;
  /**
   * Which version of a note the backend holds, without fetching it. Null when
   * it cannot say — a backend with no second writer never needs to.
   */
  readVersion(target: WorkspaceTarget, path: string): Promise<string | null>;
  deleteFile(target: WorkspaceTarget, path: string): Promise<{ commitSha?: string }>;
  revert(target: WorkspaceTarget, commitSha: string): Promise<void>;
  batch(
    target: WorkspaceTarget,
    message: string,
    operations: BatchOp[],
    overwrite: boolean,
  ): Promise<BatchResult>;
  /** Move a note and rewrite the `[[wiki links]]` that pointed at it. */
  renameNote(
    target: WorkspaceTarget,
    oldPath: string,
    newPath: string,
    message: string,
    overwrite: boolean,
  ): Promise<RenameResult>;

  /** Create a note, never over an existing one. Throws a {@link SaveNoteError}. */
  createNote(args: CreateNoteArgs): Promise<SaveNoteResponse>;
  /** Save a note in place. Throws a {@link SaveNoteError}. */
  updateNote(args: UpdateNoteArgs): Promise<SaveNoteResponse>;
  /** Save a note under a new name. Throws a {@link SaveNoteError}. */
  saveNoteAs(args: SaveNoteAsArgs): Promise<SaveNoteResponse>;

  /** Store a binary file (an image) at `path`, never over an existing one. */
  uploadAsset(target: WorkspaceTarget, path: string, contentBase64: string): Promise<void>;
  /** Persist the workspace's settings and keybindings. */
  saveSettings(
    target: WorkspaceTarget,
    settings: Record<string, unknown>,
    keybindings: unknown,
  ): Promise<void>;
  /** Each file's last-commit time, for "recently updated" sorting. */
  recentFiles(owner: string, repo: string, signal?: AbortSignal): Promise<Record<string, string>>;
  /** The commits that changed one note, newest first. */
  noteHistory(target: WorkspaceTarget, path: string, limit: number): Promise<NoteVersion[]>;
  /** When notes were updated and created, as far as the backend knows. */
  noteDates(owner: string, repo: string, signal?: AbortSignal): Promise<NoteDates>;
  /** A year of writes by day, or null when the backend keeps no such record. */
  activity(target: WorkspaceTarget, signal?: AbortSignal): Promise<Activity | null>;
};
