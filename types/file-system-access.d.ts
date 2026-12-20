// Ambient types for the parts of the File System Access API that TypeScript's
// bundled lib.dom.d.ts still doesn't ship (as of TS 5.9): the permission
// methods on FileSystemHandle, and the showDirectoryPicker() entry point
// itself. The handle/writable-stream interfaces (FileSystemDirectoryHandle,
// FileSystemFileHandle, FileSystemWritableFileStream) ARE already in
// lib.dom.d.ts and need no patching — only these are missing.
//
// No imports/exports here on purpose: that keeps this a global script file,
// so the `interface` declarations below merge straight into the real DOM
// globals rather than needing `declare global { ... }`.

interface FileSystemHandlePermissionDescriptor {
  mode?: "read" | "readwrite";
}

interface FileSystemHandle {
  queryPermission(
    descriptor?: FileSystemHandlePermissionDescriptor,
  ): Promise<PermissionState>;
  requestPermission(
    descriptor?: FileSystemHandlePermissionDescriptor,
  ): Promise<PermissionState>;
}

interface DirectoryPickerOptions {
  id?: string;
  mode?: "read" | "readwrite";
  startIn?:
    | FileSystemHandle
    | "desktop"
    | "documents"
    | "downloads"
    | "music"
    | "pictures"
    | "videos";
}

interface Window {
  showDirectoryPicker(
    options?: DirectoryPickerOptions,
  ): Promise<FileSystemDirectoryHandle>;
}

// TypeScript's lib.dom.d.ts also omits the whole async-iterable part of
// FileSystemDirectoryHandle (entries()/values()/keys(), and iterating the
// handle itself with `for await`) — real Chromium has shipped all of these
// for years.
interface FileSystemDirectoryHandle {
  entries(): AsyncIterableIterator<[string, FileSystemHandle]>;
  values(): AsyncIterableIterator<FileSystemHandle>;
  keys(): AsyncIterableIterator<string>;
  [Symbol.asyncIterator](): AsyncIterableIterator<[string, FileSystemHandle]>;
}
