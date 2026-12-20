import { describe, expect, it } from "vitest";

import { noteIcon, setNoteIcon } from "@/lib/markdown/note-icon";

describe("noteIcon", () => {
  it("reads the icon from leading frontmatter", () => {
    expect(noteIcon("---\nicon: 📝\n---\n\nbody")).toBe("📝");
  });

  it("strips surrounding quotes", () => {
    expect(noteIcon('---\nicon: "🚀"\n---\nbody')).toBe("🚀");
    expect(noteIcon("---\nicon: '🔥'\n---\nbody")).toBe("🔥");
  });

  it("works alongside other frontmatter keys", () => {
    expect(noteIcon("---\ntitle: x\nicon: 🌊\ntags: [a]\n---\nbody")).toBe("🌊");
  });

  it("returns null without frontmatter or icon", () => {
    expect(noteIcon("# just a note")).toBeNull();
    expect(noteIcon("---\ntitle: x\n---\nbody")).toBeNull();
    expect(noteIcon("---\nicon:\n---\nbody")).toBeNull();
  });

  it("ignores an icon key outside the frontmatter", () => {
    expect(noteIcon("body\n\nicon: 📝")).toBeNull();
    expect(noteIcon("---\ntitle: x\n---\nicon: 📝")).toBeNull();
  });

  it("handles a frontmatter block that ends the file", () => {
    expect(noteIcon("---\nicon: 📝\n---")).toBe("📝");
  });
});

describe("setNoteIcon", () => {
  it("replaces an existing icon line", () => {
    expect(setNoteIcon("---\nicon: 📝\n---\nbody", "🚀")).toBe(
      "---\nicon: 🚀\n---\nbody",
    );
    expect(noteIcon(setNoteIcon("---\ntitle: x\nicon: 📝\n---\nbody", "🔥"))).toBe(
      "🔥",
    );
  });

  it("inserts the icon into a block that lacks one", () => {
    const out = setNoteIcon("---\ntitle: x\n---\nbody", "📌");
    expect(noteIcon(out)).toBe("📌");
    expect(out).toContain("title: x");
  });

  it("creates a frontmatter block when the note has none", () => {
    expect(setNoteIcon("# Hello", "⭐")).toBe("---\nicon: ⭐\n---\n\n# Hello");
    expect(noteIcon(setNoteIcon("plain body", "💡"))).toBe("💡");
  });

  it("removes the icon line, keeping other keys", () => {
    expect(setNoteIcon("---\ntitle: x\nicon: 📝\n---\nbody", null)).toBe(
      "---\ntitle: x\n---\nbody",
    );
  });

  it("drops the whole block when removing the only key", () => {
    expect(setNoteIcon("---\nicon: 📝\n---\nbody", null)).toBe("body");
  });

  it("is a no-op when clearing a note that has no icon", () => {
    expect(setNoteIcon("# Hello", null)).toBe("# Hello");
    expect(setNoteIcon("---\ntitle: x\n---\nbody", null)).toBe(
      "---\ntitle: x\n---\nbody",
    );
  });

  it("preserves CRLF line endings", () => {
    expect(setNoteIcon("---\r\nicon: 📝\r\n---\r\nbody", "🚀")).toBe(
      "---\r\nicon: 🚀\r\n---\r\nbody",
    );
  });
});
