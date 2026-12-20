import { describe, expect, it } from "vitest";

import { isBodyDirty, normalizeEditorText } from "@/lib/markdown/dirty";

describe("normalizeEditorText", () => {
  it("converts CRLF and CR to LF", () => {
    expect(normalizeEditorText("a\r\nb\rc\nd")).toBe("a\nb\nc\nd");
  });

  it("leaves LF-only text unchanged", () => {
    expect(normalizeEditorText("a\nb\nc")).toBe("a\nb\nc");
  });
});

describe("isBodyDirty", () => {
  it("is not dirty when text is identical", () => {
    expect(isBodyDirty("hello world", "hello world")).toBe(false);
  });

  it("is not dirty when only line endings differ (CRLF vs LF)", () => {
    // The editor normalizes GitHub's CRLF to LF on load — that must not count
    // as an edit, or every CRLF note would open pre-dirtied.
    expect(isBodyDirty("line1\nline2\n", "line1\r\nline2\r\n")).toBe(false);
  });

  it("is dirty after a single character is added", () => {
    expect(isBodyDirty("hello!", "hello")).toBe(true);
  });

  it("is not dirty once an edit is undone back to the saved body", () => {
    const saved = "the quick brown fox";
    const edited = "the quick red brown fox";
    expect(isBodyDirty(edited, saved)).toBe(true);
    // Undo restores the exact saved text → clean again.
    expect(isBodyDirty(saved, saved)).toBe(false);
  });

  it("treats trailing-whitespace changes as real edits", () => {
    // Only line endings are normalized; a genuine trailing space is a change.
    expect(isBodyDirty("hello ", "hello")).toBe(true);
  });
});
