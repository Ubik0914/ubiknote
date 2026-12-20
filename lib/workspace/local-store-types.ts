// Shared shape between the local workspace's two storage backends — IndexedDB
// (lib/workspace/local-store-idb.ts) and a real linked folder
// (lib/workspace/local-store-fs.ts). lib/workspace/local-store.ts is the dispatcher
// that picks one and re-exports the same function names either way, so every
// existing caller (file-api.ts, save-note.ts, the /local route, ...) stays
// unaware that a second backend exists at all.
//
// Kept in its own file (rather than living in local-store.ts) so both backend
// modules can import the type without a circular import through the
// dispatcher.

export type LocalFile = {
  /** Workspace-relative POSIX path, e.g. `Folder/Note.md`. */
  path: string;
  /** Full file content, frontmatter included. */
  content: string;
  /** Last-write epoch ms, for "recently updated" sorting. */
  updatedAt: number;
};

/**
 * The storage surface a backend must provide. Deliberately identical to
 * local-store.ts's pre-existing IndexedDB-only API (see git history) — this
 * interface didn't invent anything new, it just names the shape that already
 * existed so a second implementation can satisfy it too.
 *
 * Backends do their own I/O only; firing the store-changed event after a mutation
 * is the dispatcher's job (local-store.ts), not the backend's — that keeps
 * "notify the UI" a single, once-only concern instead of something each
 * backend has to remember to do identically.
 */
export type LocalStoreBackend = {
  listFiles(): Promise<LocalFile[]>;
  listPaths(): Promise<string[]>;
  getFile(path: string): Promise<string | null>;
  putFile(path: string, content: string): Promise<void>;
  fileExists(path: string): Promise<boolean>;
  deleteFile(path: string): Promise<void>;
  deleteDir(dirPath: string): Promise<void>;
  moveDir(oldDir: string, newDir: string): Promise<Array<[string, string]>>;
  renameFile(oldPath: string, newPath: string): Promise<void>;
  /**
   * Attachments — images, audio, video, PDFs (lib/workspace/media.ts) — as
   * bytes. Kept apart from the notes: they are never read as text, so they
   * stay out of listFiles(), and listMediaPaths() is what puts them in the
   * workspace's path list.
   */
  putMedia(path: string, data: Blob): Promise<void>;
  getMedia(path: string): Promise<Blob | null>;
  listMediaPaths(): Promise<string[]>;
  /**
   * The text files directly inside one folder, as workspace paths — hidden
   * folders included, which listPaths() never enters. For the app's own
   * config folders, whose files are found by listing rather than by name
   * (`.workspace-md/protocols/`, lib/protocols/local-store.ts).
   */
  listDirFiles(dir: string): Promise<string[]>;
};
