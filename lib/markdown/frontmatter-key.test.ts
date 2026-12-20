import { describe, expect, it } from "vitest";

import { readFrontmatterKey, setFrontmatterKey } from "@/lib/markdown/frontmatter-key";

describe("readFrontmatterKey", () => {
  it("reads a key, unquoted, case-insensitively", () => {
    expect(readFrontmatterKey("---\nColor: yellow\n---\nbody", "color")).toBe("yellow");
    expect(readFrontmatterKey("---\ncolor: 'yellow'\n---\n", "color")).toBe("yellow");
  });

  it("is null without frontmatter, without the key, or with an empty value", () => {
    expect(readFrontmatterKey("body only", "color")).toBeNull();
    expect(readFrontmatterKey("---\ntitle: A\n---\n", "color")).toBeNull();
    expect(readFrontmatterKey("---\ncolor:\n---\n", "color")).toBeNull();
  });

  it("does not read a matching line from the body", () => {
    expect(readFrontmatterKey("# Note\n\ncolor: yellow\n", "color")).toBeNull();
  });
});

describe("setFrontmatterKey", () => {
  it("adds a block to a note that has none", () => {
    expect(setFrontmatterKey("# Note\n", "color", "blue")).toBe(
      "---\ncolor: blue\n---\n# Note\n",
    );
  });

  it("adds a key to an existing block, leaving the rest alone", () => {
    expect(setFrontmatterKey("---\ntitle: A\n---\nbody", "color", "blue")).toBe(
      "---\ntitle: A\ncolor: blue\n---\nbody",
    );
  });

  it("replaces a key in place rather than reordering the block", () => {
    expect(
      setFrontmatterKey("---\ncolor: red\ntitle: A\n---\nbody", "color", "blue"),
    ).toBe("---\ncolor: blue\ntitle: A\n---\nbody");
  });

  it("leaves lines it does not understand exactly as they were", () => {
    // frontmatter.ts would refuse this block; this only touches one line.
    const raw = "---\nnested:\n  a: 1\n# a comment\ncolor: red\n---\nbody";
    expect(setFrontmatterKey(raw, "color", "blue")).toBe(
      "---\nnested:\n  a: 1\n# a comment\ncolor: blue\n---\nbody",
    );
  });

  it("removes a key, and the block too when nothing is left", () => {
    expect(setFrontmatterKey("---\ntitle: A\ncolor: red\n---\nbody", "color", null)).toBe(
      "---\ntitle: A\n---\nbody",
    );
    expect(setFrontmatterKey("---\ncolor: red\n---\nbody", "color", null)).toBe("body");
  });

  it("takes a key's block list with it when removing or replacing", () => {
    const raw = "---\ntags:\n  - a\n  - b\ntitle: A\n---\nbody";
    expect(setFrontmatterKey(raw, "tags", null)).toBe("---\ntitle: A\n---\nbody");
    expect(setFrontmatterKey(raw, "tags", "[c, d]")).toBe(
      "---\ntags: [c, d]\ntitle: A\n---\nbody",
    );
  });

  it("is a no-op when removing a key that isn't there", () => {
    expect(setFrontmatterKey("---\ntitle: A\n---\nbody", "color", null)).toBe(
      "---\ntitle: A\n---\nbody",
    );
    expect(setFrontmatterKey("body", "color", null)).toBe("body");
  });

  it("follows the note's own line endings", () => {
    expect(setFrontmatterKey("---\r\ntitle: A\r\n---\r\nbody", "color", "blue")).toBe(
      "---\r\ntitle: A\r\ncolor: blue\r\n---\r\nbody",
    );
  });
});
