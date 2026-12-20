import { beforeEach, describe, expect, it, vi } from "vitest";

import {
  cachedTreeRows,
  markdownPaths,
  MAX_AGE_MS,
  readLastView,
  writeLastView,
} from "@/lib/workspace/last-view";

// This cache is read on the first frame of a cold load. The cases worth
// holding down: a read never hands back something that would be painted as if
// it were current, and it never carries a note's words — the first paint draws
// a placeholder for the note, not an unstyled copy of it.

const store = new Map<string, string>();

function fakeStorage(overrides: Partial<Storage> = {}): Storage {
  return {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => void store.set(k, v),
    removeItem: (k: string) => void store.delete(k),
    clear: () => store.clear(),
    key: () => null,
    length: 0,
    ...overrides,
  } as Storage;
}

beforeEach(() => {
  store.clear();
  vi.stubGlobal("localStorage", fakeStorage());
});

describe("writeLastView / readLastView", () => {
  it("remembers the tree", () => {
    writeLastView("o", "r", { paths: ["a.md", "b.md"] });
    expect(readLastView("o", "r")?.paths).toEqual(["a.md", "b.md"]);
  });

  it("drops the note body an older version kept, on the next write", () => {
    store.set(
      "websidian:lastView:o/r",
      JSON.stringify({ paths: ["a.md"], note: { path: "a.md", body: "# A" }, savedAt: Date.now() }),
    );
    expect(readLastView("o", "r")).not.toHaveProperty("note");
    writeLastView("o", "r", { paths: ["a.md"] });
    expect(JSON.parse(store.get("websidian:lastView:o/r")!)).not.toHaveProperty("note");
  });

  it("keeps each workspace separate", () => {
    writeLastView("o", "one", { paths: ["one.md"] });
    writeLastView("o", "two", { paths: ["two.md"] });
    expect(readLastView("o", "one")?.paths).toEqual(["one.md"]);
    expect(readLastView("o", "two")?.paths).toEqual(["two.md"]);
  });

  it("does not hand back a snapshot old enough to have gone wrong", () => {
    writeLastView("o", "r", { paths: ["a.md"] });
    const raw = JSON.parse(store.get("websidian:lastView:o/r")!);
    raw.savedAt = Date.now() - MAX_AGE_MS - 1;
    store.set("websidian:lastView:o/r", JSON.stringify(raw));
    expect(readLastView("o", "r")).toBeNull();
  });

  it("reads nothing rather than throwing on anything it finds", () => {
    for (const junk of ["", "{", "null", "[]", '{"paths":"not a list"}', '{"savedAt":0}']) {
      store.set("websidian:lastView:o/r", junk);
      expect(() => readLastView("o", "r")).not.toThrow();
      expect(readLastView("o", "r")).toBeNull();
    }
  });

  it("keeps only the strings out of a half-corrupted path list", () => {
    store.set(
      "websidian:lastView:o/r",
      JSON.stringify({ paths: ["a.md", 7, null, "b.md"], note: null, savedAt: Date.now() }),
    );
    expect(readLastView("o", "r")?.paths).toEqual(["a.md", "b.md"]);
  });

  it("throws nothing when storage refuses to be written", () => {
    vi.stubGlobal(
      "localStorage",
      fakeStorage({
        setItem: () => {
          throw new DOMException("QuotaExceededError");
        },
      }),
    );
    expect(() => writeLastView("o", "r", { paths: ["a.md"] })).not.toThrow();
  });

  it("forgets the old snapshot rather than keeping one it could not update", () => {
    // A stale snapshot that cannot be refreshed is worse than none: it would
    // be painted on every future load as if it were where the person left off.
    writeLastView("o", "r", { paths: ["old.md"] });
    vi.stubGlobal(
      "localStorage",
      fakeStorage({
        setItem: () => {
          throw new DOMException("QuotaExceededError");
        },
      }),
    );
    writeLastView("o", "r", { paths: ["new.md"] });
    vi.stubGlobal("localStorage", fakeStorage());
    expect(readLastView("o", "r")).toBeNull();
  });

  it("throws nothing where there is no storage at all", () => {
    vi.stubGlobal("localStorage", undefined);
    expect(readLastView("o", "r")).toBeNull();
    expect(() => writeLastView("o", "r", { paths: ["a.md"] })).not.toThrow();
  });
});

describe("cachedTreeRows", () => {
  it("orders the way the real tree settles, so the swap does not shuffle", () => {
    const rows = cachedTreeRows(["z/deep.md", "b.md", "a.md", "z/also.md"]);
    expect(rows.map((r) => r.path)).toEqual(["a.md", "b.md", "z/also.md", "z/deep.md"]);
  });

  it("names a row by its file, without the extension", () => {
    expect(cachedTreeRows(["folder/My Note.md"])[0]).toEqual({
      path: "folder/My Note.md",
      name: "My Note",
      depth: 1,
    });
  });

  it("leaves out what the tree does not show as a note", () => {
    expect(cachedTreeRows(["a.md", "img.png", ".meta", "b.md"]).map((r) => r.path)).toEqual([
      "a.md",
      "b.md",
    ]);
  });

  it("stops at the limit rather than drawing a thousand rows nobody sees", () => {
    const many = Array.from({ length: 500 }, (_, i) => `n${String(i).padStart(3, "0")}.md`);
    expect(cachedTreeRows(many, 60)).toHaveLength(60);
  });
});

describe("markdownPaths", () => {
  const dir = (path: string, children: unknown[]) => ({
    path,
    type: "dir" as const,
    isMarkdown: false,
    children,
  });
  const file = (path: string, isMarkdown = true) => ({
    path,
    type: "file" as const,
    isMarkdown,
    children: [],
  });

  it("flattens a nested tree to its notes", () => {
    const nodes = [
      dir("f", [file("f/b.md"), dir("f/g", [file("f/g/c.md")])]),
      file("a.md"),
    ];
    expect(markdownPaths(nodes)).toEqual(["f/b.md", "f/g/c.md", "a.md"]);
  });

  it("leaves out what is not a note", () => {
    expect(markdownPaths([file("a.md"), file("img.png", false)])).toEqual(["a.md"]);
  });

  it("survives a folder with no children field", () => {
    expect(() =>
      markdownPaths([{ path: "f", type: "dir", isMarkdown: false, children: undefined }]),
    ).not.toThrow();
  });
});
