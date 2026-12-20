import { beforeEach, describe, expect, it, vi } from "vitest";

// #880: the local workspace's own record of what a delete, move or rename
// changed, and how Undo puts it back.

const files = new Map<string, string>();
const media = new Map<string, Blob>();

vi.mock("@/lib/workspace/local-store", () => ({
  listFiles: async () => [...files].map(([path, content]) => ({ path, content, updatedAt: 1 })),
  listPaths: async () => [...files.keys(), ...media.keys()],
  getFile: async (p: string) => files.get(p) ?? null,
  getMedia: async (p: string) => media.get(p) ?? null,
  putFile: async (p: string, c: string) => void files.set(p, c),
  putMedia: async (p: string, b: Blob) => void media.set(p, b),
  deleteFile: async (p: string) => {
    files.delete(p);
    media.delete(p);
  },
}));

const { journaled, revertJournal, resetJournal, JournalRevertError } = await import(
  "@/lib/workspace/local-journal"
);

beforeEach(() => {
  files.clear();
  media.clear();
  resetJournal();
});

describe("local journal", () => {
  it("undoes a delete", async () => {
    files.set("a.md", "A");
    const { id } = await journaled({ paths: ["a.md"], dirs: [] }, async () => void files.delete("a.md"));
    expect(id).toMatch(/^local-/);
    await revertJournal(id!);
    expect(files.get("a.md")).toBe("A");
  });

  it("undoes a rename, links rewritten elsewhere included", async () => {
    files.set("old.md", "body");
    files.set("other.md", "see [[old]]");
    const { id } = await journaled({ paths: ["old.md", "new.md"], dirs: [] }, async () => {
      files.set("new.md", files.get("old.md")!);
      files.delete("old.md");
      files.set("other.md", "see [[new]]");
    });
    await revertJournal(id!);
    expect([...files.keys()].sort()).toEqual(["old.md", "other.md"]);
    expect(files.get("other.md")).toBe("see [[old]]");
  });

  it("puts back a deleted folder's attachments", async () => {
    files.set("F/n.md", "n");
    const png = new Blob(["x"], { type: "image/png" });
    media.set("F/p.png", png);
    const { id } = await journaled({ paths: [], dirs: ["F"] }, async () => {
      files.delete("F/n.md");
      media.delete("F/p.png");
    });
    await revertJournal(id!);
    expect(files.get("F/n.md")).toBe("n");
    expect(media.get("F/p.png")).toBe(png);
  });

  it("leaves a file edited since, and says so", async () => {
    files.set("a.md", "A");
    files.set("b.md", "B");
    const { id } = await journaled({ paths: [], dirs: [] }, async () => {
      files.set("a.md", "A2");
      files.set("b.md", "B2");
    });
    files.set("b.md", "B3 — typed later");
    await expect(revertJournal(id!)).rejects.toBeInstanceOf(JournalRevertError);
    expect(files.get("a.md")).toBe("A");
    expect(files.get("b.md")).toBe("B3 — typed later");
  });

  it("records nothing when nothing changed, and undoes only once", async () => {
    files.set("a.md", "A");
    expect((await journaled({ paths: [], dirs: [] }, async () => {})).id).toBeNull();
    const { id } = await journaled({ paths: ["a.md"], dirs: [] }, async () => void files.delete("a.md"));
    await revertJournal(id!);
    await expect(revertJournal(id!)).rejects.toBeInstanceOf(JournalRevertError);
  });
});
