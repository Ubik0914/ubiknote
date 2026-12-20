import { describe, expect, it } from "vitest";

import {
  fieldCounts,
  isEmptyQuery,
  matchesMetaQuery,
  mergeMeta,
  parseMeta,
  pruneMeta,
  relatedFrom,
  serializeMeta,
  staleNotes,
  tagCounts,
  type WorkspaceMeta,
} from "@/lib/workspace/note-meta";

const entry = (over: Partial<WorkspaceMeta["notes"][string]> = {}) => ({
  sha: "sha1",
  tags: [] as string[],
  type: null,
  status: null,
  related: [] as string[],
  ...over,
});

describe("parseMeta", () => {
  it("reads what it was given", () => {
    const meta = parseMeta(
      JSON.stringify({
        version: 1,
        vocabulary: ["Project", "idea"],
        notes: {
          "a.md": { sha: "s1", tags: ["Project"], type: "note", status: "draft", related: ["b.md"] },
        },
      }),
    );
    expect(meta.vocabulary).toEqual(["Project", "idea"]);
    expect(meta.notes["a.md"]).toEqual({
      sha: "s1",
      // Stored normalized: comparison is case-insensitive everywhere else too.
      tags: ["project"],
      type: "note",
      status: "draft",
      related: ["b.md"],
    });
  });

  it("answers with an empty one for nothing, nonsense or the wrong shape", () => {
    for (const text of [null, "", "{", "[]", "null", '"a string"', "42"]) {
      const meta = parseMeta(text);
      expect(meta.notes).toEqual({});
      expect(meta.vocabulary).toEqual([]);
    }
  });

  it("drops the parts that are the wrong shape and keeps the rest", () => {
    const meta = parseMeta(
      JSON.stringify({
        vocabulary: ["ok", 7, "", "ok"],
        notes: {
          "good.md": { sha: "s", tags: ["x", 3], type: 5, status: "  ", related: ["y.md", null] },
          "bad.md": "not an object",
          "also-bad.md": ["array"],
        },
      }),
    );
    expect(meta.vocabulary).toEqual(["ok"]);
    expect(Object.keys(meta.notes)).toEqual(["good.md"]);
    expect(meta.notes["good.md"]).toEqual({
      sha: "s",
      tags: ["x"],
      type: null,
      status: null,
      related: ["y.md"],
    });
  });

  it("round-trips through serializeMeta, with the notes in order", () => {
    const meta = mergeMeta(parseMeta(null), [
      { path: "b.md", sha: "s2", tags: ["two"] },
      { path: "a.md", sha: "s1", tags: ["one"] },
    ]);
    const text = serializeMeta(meta);
    expect(Object.keys(parseMeta(text).notes)).toEqual(["a.md", "b.md"]);
    expect(parseMeta(text).vocabulary).toEqual(["two", "one"]);
    expect(text.endsWith("\n")).toBe(true);
  });
});

describe("mergeMeta", () => {
  it("leaves alone what an update does not mention", () => {
    const first = mergeMeta(parseMeta(null), [
      { path: "a.md", sha: "s1", tags: ["x"], type: "note", status: "draft" },
    ]);
    const second = mergeMeta(first, [{ path: "a.md", related: ["b.md"] }]);
    expect(second.notes["a.md"]).toEqual({
      sha: "s1",
      tags: ["x"],
      type: "note",
      status: "draft",
      related: ["b.md"],
    });
  });

  it("replaces the fields it does mention, and can clear one", () => {
    const first = mergeMeta(parseMeta(null), [{ path: "a.md", tags: ["x", "y"], type: "note" }]);
    const second = mergeMeta(first, [{ path: "a.md", tags: ["z"], type: null }]);
    expect(second.notes["a.md"].tags).toEqual(["z"]);
    expect(second.notes["a.md"].type).toBeNull();
  });

  it("grows the vocabulary by use, once per tag", () => {
    const meta = mergeMeta(parseMeta(null), [
      { path: "a.md", tags: ["Project", "idea"] },
      { path: "b.md", tags: ["project", "#idea", "new"] },
    ]);
    // "project" was already there in another casing, and `#idea` is `idea`.
    expect(meta.vocabulary).toEqual(["Project", "idea", "new"]);
  });

  it("de-duplicates a note's own tags", () => {
    const meta = mergeMeta(parseMeta(null), [{ path: "a.md", tags: ["x", "X", "#x", " x "] }]);
    expect(meta.notes["a.md"].tags).toEqual(["x"]);
  });
});

describe("staleNotes / pruneMeta", () => {
  const meta = mergeMeta(parseMeta(null), [
    { path: "a.md", sha: "s1" },
    { path: "b.md", sha: "s2" },
  ]);

  it("names the notes whose copy was read at another blob", () => {
    expect(
      staleNotes(meta, [
        { path: "a.md", sha: "s1" },
        { path: "b.md", sha: "CHANGED" },
        { path: "c.md", sha: "s3" },
      ]),
    ).toEqual(["b.md", "c.md"]);
  });

  it("forgets notes that are no longer there", () => {
    expect(Object.keys(pruneMeta(meta, ["a.md"]).notes)).toEqual(["a.md"]);
  });
});

describe("matchesMetaQuery", () => {
  const note = entry({ tags: ["project", "idea"], type: "note", status: "draft", related: ["b.md"] });

  it("wants every tag, whatever the casing", () => {
    expect(matchesMetaQuery("a.md", note, { tags: ["Project"] })).toBe(true);
    expect(matchesMetaQuery("a.md", note, { tags: ["project", "idea"] })).toBe(true);
    expect(matchesMetaQuery("a.md", note, { tags: ["project", "missing"] })).toBe(false);
  });

  it("matches type and status without caring about case", () => {
    expect(matchesMetaQuery("a.md", note, { type: "NOTE" })).toBe(true);
    expect(matchesMetaQuery("a.md", note, { status: "active" })).toBe(false);
  });

  it("keeps a folder query to that folder", () => {
    expect(matchesMetaQuery("Work/a.md", note, { folder: "Work" })).toBe(true);
    expect(matchesMetaQuery("Work/a.md", note, { folder: "Work/" })).toBe(true);
    expect(matchesMetaQuery("Working/a.md", note, { folder: "Work" })).toBe(false);
    expect(matchesMetaQuery("a.md", note, { folder: "Work" })).toBe(false);
  });

  it("finds the untagged", () => {
    expect(matchesMetaQuery("a.md", note, { untagged: true })).toBe(false);
    expect(matchesMetaQuery("a.md", entry(), { untagged: true })).toBe(true);
  });

  it("reads a relation from either end", () => {
    expect(matchesMetaQuery("a.md", note, { relatedTo: "b.md" })).toBe(true);
    // c.md does not name b.md, but b.md names c.md.
    expect(
      matchesMetaQuery("c.md", entry(), { relatedTo: "b.md" }, new Set(["c.md"])),
    ).toBe(true);
    expect(matchesMetaQuery("c.md", entry(), { relatedTo: "b.md" })).toBe(false);
  });

  it("knows when it was asked nothing", () => {
    expect(isEmptyQuery({})).toBe(true);
    expect(isEmptyQuery({ tags: [] })).toBe(true);
    expect(isEmptyQuery({ untagged: true })).toBe(false);
  });
});

describe("counts", () => {
  const meta = mergeMeta(parseMeta(null), [
    { path: "a.md", tags: ["project"], type: "note", status: "draft" },
    { path: "b.md", tags: ["project", "idea"], type: "note" },
    { path: "c.md", tags: [], type: "goal" },
  ]);

  it("counts the tags, most used first", () => {
    expect(tagCounts(meta)).toEqual([
      { tag: "project", count: 2 },
      { tag: "idea", count: 1 },
    ]);
  });

  it("keeps a vocabulary entry nothing carries, at zero", () => {
    const withGhost = { ...meta, vocabulary: [...meta.vocabulary, "retired"] };
    expect(tagCounts(withGhost)).toContainEqual({ tag: "retired", count: 0 });
  });

  it("counts types and statuses", () => {
    expect(fieldCounts(meta, "type")).toEqual([
      { value: "note", count: 2 },
      { value: "goal", count: 1 },
    ]);
    expect(fieldCounts(meta, "status")).toEqual([{ value: "draft", count: 1 }]);
  });

  it("reads a note's own relations back", () => {
    const related = mergeMeta(meta, [{ path: "a.md", related: ["b.md", "c.md"] }]);
    expect([...relatedFrom(related, "a.md")]).toEqual(["b.md", "c.md"]);
    expect([...relatedFrom(related, "zzz.md")]).toEqual([]);
  });
});
