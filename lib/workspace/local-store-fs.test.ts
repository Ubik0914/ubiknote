import { describe, expect, it } from "vitest";

import {
  deleteDirFs,
  deleteFileFs,
  fileExistsFs,
  getFileFs,
  listFilesFs,
  listPathsFs,
  moveDirFs,
  putFileFs,
  renameFileFs,
} from "@/lib/workspace/local-store-fs";

// A minimal in-memory stand-in for the File System Access API's handle
// classes — just the surface local-store-fs.ts actually calls
// (getDirectoryHandle/getFileHandle/removeEntry/entries on a directory;
// getFile/createWritable on a file). The real browser API can't run under
// Vitest at all (jsdom doesn't implement it, and the OS-native folder picker
// isn't something a headless test can drive either way), so this fake is
// what makes the traversal/read/write logic itself testable without a
// browser — see local-store.ts's dispatcher for the real handle wiring, and
// the app's own manual/E2E testing for the picker and real-disk I/O.

class FakeNotFoundError extends DOMException {
  constructor(message: string) {
    super(message, "NotFoundError");
  }
}

class FakeFileHandle {
  readonly kind = "file" as const;
  content = "";
  lastModified = 0;

  constructor(public name: string) {}

  async getFile(): Promise<File> {
    return {
      text: async () => this.content,
      lastModified: this.lastModified,
    } as unknown as File;
  }

  async createWritable(): Promise<FileSystemWritableFileStream> {
    let buf = "";
    return {
      write: async (data: string) => {
        buf = data;
      },
      close: async () => {
        this.content = buf;
        this.lastModified += 1;
      },
    } as unknown as FileSystemWritableFileStream;
  }
}

class FakeDirHandle {
  readonly kind = "directory" as const;
  children = new Map<string, FakeDirHandle | FakeFileHandle>();

  constructor(public name: string) {}

  async getDirectoryHandle(
    name: string,
    options?: { create?: boolean },
  ): Promise<FileSystemDirectoryHandle> {
    const existing = this.children.get(name);
    if (existing) {
      if (existing.kind !== "directory") {
        throw new DOMException(`${name} is a file`, "TypeMismatchError");
      }
      return existing as unknown as FileSystemDirectoryHandle;
    }
    if (!options?.create) throw new FakeNotFoundError(`No directory ${name}`);
    const created = new FakeDirHandle(name);
    this.children.set(name, created);
    return created as unknown as FileSystemDirectoryHandle;
  }

  async getFileHandle(
    name: string,
    options?: { create?: boolean },
  ): Promise<FileSystemFileHandle> {
    const existing = this.children.get(name);
    if (existing) {
      if (existing.kind !== "file") {
        throw new DOMException(`${name} is a directory`, "TypeMismatchError");
      }
      return existing as unknown as FileSystemFileHandle;
    }
    if (!options?.create) throw new FakeNotFoundError(`No file ${name}`);
    const created = new FakeFileHandle(name);
    this.children.set(name, created);
    return created as unknown as FileSystemFileHandle;
  }

  async removeEntry(name: string): Promise<void> {
    if (!this.children.has(name)) throw new FakeNotFoundError(`No entry ${name}`);
    this.children.delete(name);
  }

  async *entries(): AsyncIterableIterator<[string, FileSystemHandle]> {
    for (const [name, handle] of this.children) {
      yield [name, handle as unknown as FileSystemHandle];
    }
  }
}

function fakeRoot(): FileSystemDirectoryHandle {
  return new FakeDirHandle("root") as unknown as FileSystemDirectoryHandle;
}

describe("local-store-fs", () => {
  it("round-trips a top-level file", async () => {
    const root = fakeRoot();
    await putFileFs(root, "Note.md", "# Hello");
    expect(await getFileFs(root, "Note.md")).toBe("# Hello");
    expect(await listPathsFs(root)).toEqual(["Note.md"]);
  });

  it("creates intermediate directories for a nested path", async () => {
    const root = fakeRoot();
    await putFileFs(root, "a/b/c/Deep.md", "deep");
    expect(await getFileFs(root, "a/b/c/Deep.md")).toBe("deep");
    expect(await listPathsFs(root)).toEqual(["a/b/c/Deep.md"]);
  });

  it("overwrites an existing file in place", async () => {
    const root = fakeRoot();
    await putFileFs(root, "Note.md", "one");
    await putFileFs(root, "Note.md", "two");
    expect(await getFileFs(root, "Note.md")).toBe("two");
    expect(await listPathsFs(root)).toEqual(["Note.md"]);
  });

  it("getFile returns null for a missing path, including a missing parent dir", async () => {
    const root = fakeRoot();
    expect(await getFileFs(root, "Nope.md")).toBeNull();
    expect(await getFileFs(root, "no/such/dir/Nope.md")).toBeNull();
  });

  it("fileExists reflects presence and absence", async () => {
    const root = fakeRoot();
    expect(await fileExistsFs(root, "Note.md")).toBe(false);
    await putFileFs(root, "Note.md", "x");
    expect(await fileExistsFs(root, "Note.md")).toBe(true);
  });

  it("skips dot-directories and non-Markdown files when listing", async () => {
    const root = fakeRoot();
    await putFileFs(root, "Visible.md", "yes");
    await putFileFs(root, ".git/config", "should not appear");
    await putFileFs(root, "picture.png", "should not appear either");
    // A tracked file inside an otherwise-untracked-extension sibling folder
    // still counts — only the directory *name* gates recursion.
    await putFileFs(root, "assets/Notes.md", "tracked");
    expect((await listPathsFs(root)).sort()).toEqual(
      ["Visible.md", "assets/Notes.md"].sort(),
    );
  });

  it("tracks a .meta marker file (the empty-folder convention)", async () => {
    const root = fakeRoot();
    await putFileFs(root, "Empty/.meta", "");
    expect(await listPathsFs(root)).toEqual(["Empty/.meta"]);
  });

  it("listFiles returns path+content+updatedAt for every tracked file", async () => {
    const root = fakeRoot();
    await putFileFs(root, "a.md", "A");
    await putFileFs(root, "sub/b.md", "B");
    const files = await listFilesFs(root);
    expect(files.map((f) => [f.path, f.content]).sort()).toEqual(
      [
        ["a.md", "A"],
        ["sub/b.md", "B"],
      ].sort(),
    );
    expect(files.every((f) => typeof f.updatedAt === "number")).toBe(true);
  });

  it("deleteFile removes the file and no-ops if it's already gone", async () => {
    const root = fakeRoot();
    await putFileFs(root, "Note.md", "x");
    await deleteFileFs(root, "Note.md");
    expect(await fileExistsFs(root, "Note.md")).toBe(false);
    // Already gone — must not throw.
    await expect(deleteFileFs(root, "Note.md")).resolves.toBeUndefined();
    // Missing parent directory entirely — also must not throw.
    await expect(deleteFileFs(root, "no/such/dir/Note.md")).resolves.toBeUndefined();
  });

  it("deleteDir removes every tracked file under the prefix, leaves siblings", async () => {
    const root = fakeRoot();
    await putFileFs(root, "Folder/a.md", "A");
    await putFileFs(root, "Folder/sub/b.md", "B");
    await putFileFs(root, "Outside.md", "kept");
    await deleteDirFs(root, "Folder");
    expect(await listPathsFs(root)).toEqual(["Outside.md"]);
  });

  it("deleteDir on a missing folder is a no-op", async () => {
    const root = fakeRoot();
    await expect(deleteDirFs(root, "Nope")).resolves.toBeUndefined();
  });

  it("moveDir relocates every file under the prefix, preserving sub-paths", async () => {
    const root = fakeRoot();
    await putFileFs(root, "Old/a.md", "A");
    await putFileFs(root, "Old/sub/b.md", "B");
    await putFileFs(root, "Outside.md", "kept");
    const moved = await moveDirFs(root, "Old", "New");
    expect(moved.sort()).toEqual(
      [
        ["Old/a.md", "New/a.md"],
        ["Old/sub/b.md", "New/sub/b.md"],
      ].sort(),
    );
    expect((await listPathsFs(root)).sort()).toEqual(
      ["New/a.md", "New/sub/b.md", "Outside.md"].sort(),
    );
    expect(await getFileFs(root, "New/sub/b.md")).toBe("B");
    expect(await fileExistsFs(root, "Old/a.md")).toBe(false);
  });

  it("renameFile moves content and rejects a missing source or an occupied destination", async () => {
    const root = fakeRoot();
    await putFileFs(root, "a.md", "content");
    await renameFileFs(root, "a.md", "b.md");
    expect(await getFileFs(root, "b.md")).toBe("content");
    expect(await fileExistsFs(root, "a.md")).toBe(false);

    await expect(renameFileFs(root, "missing.md", "x.md")).rejects.toThrow(
      "No file at missing.md",
    );

    await putFileFs(root, "c.md", "other");
    await expect(renameFileFs(root, "b.md", "c.md")).rejects.toThrow(
      "A file already exists at c.md",
    );
  });

  it("renaming a path to itself is a no-op", async () => {
    const root = fakeRoot();
    await putFileFs(root, "a.md", "content");
    await renameFileFs(root, "a.md", "a.md");
    expect(await getFileFs(root, "a.md")).toBe("content");
  });
});
