import { describe, expect, it } from "vitest";

import { exportFileName } from "@/lib/workspace/export";

describe("exportFileName", () => {
  it("uses the note's own name, with the asked-for extension", () => {
    expect(exportFileName("note.md", "md")).toBe("note.md");
    expect(exportFileName("note.md", "pdf")).toBe("note.pdf");
    expect(exportFileName("Work/notes/old.md", "pdf")).toBe("old.pdf");
  });

  it("keeps dots inside the name", () => {
    expect(exportFileName("v1.2 release.md", "pdf")).toBe("v1.2 release.pdf");
  });

  it("keeps non-ASCII names intact", () => {
    expect(exportFileName("カテゴリ/技術/設計.md", "pdf")).toBe("設計.pdf");
  });

  it("never produces a bare dotfile", () => {
    // ".md" would be hidden on Unix and rejected outright by Windows.
    expect(exportFileName("", "md")).toBe("note.md");
    expect(exportFileName("Work/", "md")).toBe("note.md");
    expect(exportFileName("   .md", "md")).toBe("note.md");
  });

  it("leaves a leading-dot filename as its own name", () => {
    // `lastIndexOf(".") > 0` — the dot at index 0 is part of the name, not an
    // extension separator.
    expect(exportFileName(".gitignore", "md")).toBe(".gitignore.md");
  });
});
