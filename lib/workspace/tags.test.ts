import { describe, expect, it } from "vitest";

import { collectTagCounts, extractTags, noteMatchesTag } from "@/lib/workspace/tags";

describe("extractTags", () => {
  it("reads a frontmatter block list", () => {
    const note = "---\ntags:\n  - alpha\n  - Beta\n---\nbody\n";
    expect(extractTags(note)).toEqual(["alpha", "Beta"]);
  });

  it("reads a frontmatter flow list and a comma scalar", () => {
    expect(extractTags("---\ntags: [a, b]\n---\n")).toEqual(["a", "b"]);
    expect(extractTags("---\ntags: a, b\n---\n")).toEqual(["a", "b"]);
  });

  it("accepts the singular `tag:` key and strips a leading #", () => {
    expect(extractTags("---\ntag: '#done'\n---\n")).toEqual(["done"]);
  });

  it("reads inline hashtags from the body", () => {
    expect(extractTags("see #project and #a/b here")).toEqual(["project", "a/b"]);
  });

  it("ignores bare-number hashtags and mid-word hashes", () => {
    expect(extractTags("issue #123 and c#sharp and email a#b")).toEqual([]);
  });

  it("merges frontmatter and inline, de-duplicating case-insensitively", () => {
    const note = "---\ntags: [Work]\n---\nmore #work and #home\n";
    expect(extractTags(note)).toEqual(["Work", "home"]);
  });
});

describe("collectTagCounts", () => {
  it("counts notes per tag, sorted by count then name", () => {
    const docs = [
      { content: "---\ntags: [a, b]\n---\n" },
      { content: "#a here" },
      { content: "#b and #c" },
    ];
    expect(collectTagCounts(docs)).toEqual([
      { tag: "a", count: 2 },
      { tag: "b", count: 2 },
      { tag: "c", count: 1 },
    ]);
  });
});

describe("noteMatchesTag", () => {
  const note = "---\ntags: [Project, done]\n---\n";
  it("matches case-insensitive substrings", () => {
    expect(noteMatchesTag(note, "proj")).toBe(true);
    expect(noteMatchesTag(note, "DONE")).toBe(true);
    expect(noteMatchesTag(note, "missing")).toBe(false);
  });
  it("empty term matches any tagged note", () => {
    expect(noteMatchesTag(note, "")).toBe(true);
    expect(noteMatchesTag("no tags here", "")).toBe(false);
  });
});
