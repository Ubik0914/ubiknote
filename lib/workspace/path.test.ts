import { describe, expect, it } from "vitest";

import {
  baseName,
  deriveNoteName,
  dirName,
  isHtml,
  isImage,
  isMarkdown,
  isMeta,
  isProtectedPath,
  safeRepoPath,
  sanitizeAttachmentName,
  uniqueAttachmentName,
} from "./path";

describe("safeRepoPath", () => {
  it("strips leading slashes and normalizes backslashes", () => {
    expect(safeRepoPath("/a/b.md")).toBe("a/b.md");
    expect(safeRepoPath("a\\b\\c.md")).toBe("a/b/c.md");
    expect(safeRepoPath("notes/Hello.md")).toBe("notes/Hello.md");
  });

  it("rejects path traversal and dot segments", () => {
    expect(safeRepoPath("../secret")).toBeNull();
    expect(safeRepoPath("a/../../etc/passwd")).toBeNull();
    expect(safeRepoPath("a/./b")).toBeNull();
    expect(safeRepoPath("a/..\\b")).toBeNull();
  });

  it("rejects empty segments (double slashes)", () => {
    expect(safeRepoPath("a//b")).toBeNull();
    expect(safeRepoPath("")).toBeNull();
  });
});

describe("isMarkdown / isMeta", () => {
  it("detects markdown case-insensitively", () => {
    expect(isMarkdown("a/b.md")).toBe(true);
    expect(isMarkdown("a/b.MD")).toBe(true);
    expect(isMarkdown("a/b.txt")).toBe(false);
  });

  it("detects .meta only as a full filename", () => {
    expect(isMeta("folder/.meta")).toBe(true);
    expect(isMeta(".meta")).toBe(true);
    expect(isMeta("folder/note.meta.md")).toBe(false);
  });
});

describe("dirName / baseName", () => {
  it("returns the owning directory (root is empty)", () => {
    expect(dirName("a/b/c.md")).toBe("a/b");
    expect(dirName("top.md")).toBe("");
  });

  it("strips directory and extension", () => {
    expect(baseName("docs/My Note.md")).toBe("My Note");
    expect(baseName("no-ext")).toBe("no-ext");
    expect(baseName(".dotfile")).toBe(".dotfile");
  });
});

describe("deriveNoteName", () => {
  it("takes the first non-empty line", () => {
    expect(deriveNoteName("Buy milk\nand eggs")).toBe("Buy milk");
    expect(deriveNoteName("\n\n  Meeting notes  \nrest")).toBe("Meeting notes");
  });

  it("strips leading markdown markers", () => {
    expect(deriveNoteName("# Project plan")).toBe("Project plan");
    expect(deriveNoteName("- todo item")).toBe("todo item");
    expect(deriveNoteName("> a quote")).toBe("a quote");
    expect(deriveNoteName("1. first step")).toBe("first step");
  });

  it("drops path-unsafe characters and collapses whitespace", () => {
    expect(deriveNoteName("a/b:c?d")).toBe("a b c d");
    expect(deriveNoteName("hello    world")).toBe("hello world");
  });

  it("returns empty for a blank body", () => {
    expect(deriveNoteName("")).toBe("");
    expect(deriveNoteName("\n   \n\t")).toBe("");
  });

  it("caps the length", () => {
    expect(deriveNoteName("x".repeat(200)).length).toBe(100);
  });
});

describe("isHtml", () => {
  it("detects a page, whatever it is spelled like", () => {
    expect(isHtml("Pages/report.html")).toBe(true);
    expect(isHtml("old.HTM")).toBe(true);
    expect(isHtml("a/b.md")).toBe(false);
    // Not a page: the extension has to be the end of the name.
    expect(isHtml("html")).toBe(false);
    expect(isHtml("notes/about.html.md")).toBe(false);
  });
});

describe("isImage", () => {
  it("detects image extensions case-insensitively", () => {
    expect(isImage("a/b.png")).toBe(true);
    expect(isImage("a/b.JPG")).toBe(true);
    expect(isImage("shot.webp")).toBe(true);
    expect(isImage("icon.svg")).toBe(true);
    expect(isImage("a/b.md")).toBe(false);
    expect(isImage("notes/plan.txt")).toBe(false);
  });
});

describe("sanitizeAttachmentName", () => {
  it("drops directories and unsafe characters, normalizes the extension to lowercase", () => {
    expect(sanitizeAttachmentName("a/b/My Shot.PNG")).toBe("My Shot.png");
    expect(sanitizeAttachmentName("a:b?c.png")).toBe("a b c.png");
    expect(sanitizeAttachmentName("plain.jpeg")).toBe("plain.jpeg");
  });

  it("returns empty when nothing usable is left", () => {
    expect(sanitizeAttachmentName("///")).toBe("");
    expect(sanitizeAttachmentName("   .png")).toBe("");
  });
});

describe("uniqueAttachmentName", () => {
  it("returns the desired name when free", () => {
    expect(uniqueAttachmentName("img", "a.png", ["img/b.png"])).toBe("a.png");
    expect(uniqueAttachmentName("", "a.png", ["notes/a.png"])).toBe("a.png");
  });

  it("adds a numeric suffix on collision, case-insensitively", () => {
    expect(
      uniqueAttachmentName("img", "shot.png", ["img/shot.png"]),
    ).toBe("shot 1.png");
    expect(
      uniqueAttachmentName("img", "shot.png", [
        "img/shot.png",
        "img/shot 1.png",
        "img/SHOT 2.PNG",
      ]),
    ).toBe("shot 3.png");
  });

  it("ignores blobs in other directories or deeper subfolders", () => {
    expect(
      uniqueAttachmentName("img", "shot.png", ["other/shot.png", "img/sub/shot.png"]),
    ).toBe("shot.png");
  });
});

describe("isProtectedPath", () => {
  it("blocks dotfiles, root dot-dirs, and risky manifests", () => {
    expect(isProtectedPath(".github/workflows/ci.yml")).toBe(true);
    expect(isProtectedPath("notes/.hidden")).toBe(true);
    expect(isProtectedPath("Dockerfile")).toBe(true);
    expect(isProtectedPath("deploy.sh")).toBe(true);
    expect(isProtectedPath("config.yaml")).toBe(true);
    expect(isProtectedPath("package.json")).toBe(true);
    expect(isProtectedPath("package-lock.json")).toBe(true);
  });

  it("allows ordinary notes", () => {
    expect(isProtectedPath("notes/todo.md")).toBe(false);
    expect(isProtectedPath("a/b/plan.md")).toBe(false);
  });

  it("lets notes be written under the archive, which is a root dot-dir", () => {
    expect(isProtectedPath(".archive/todo.md")).toBe(false);
    expect(isProtectedPath(".archive/Work/notes/old.md")).toBe(false);
  });

  it("lets wallpapers be written, and nothing else in the config directory", () => {
    expect(isProtectedPath(".workspace-md/wallpaper/kyoto.webp")).toBe(false);
    expect(isProtectedPath(".workspace-md/settings.json")).toBe(true);
    expect(isProtectedPath(".workspace-md/appearance.json")).toBe(true);
    // The carve-out is the folder, not its name as a prefix.
    expect(isProtectedPath(".workspace-md/wallpapers.json")).toBe(true);
    // And the rules below the root-dot one still apply inside it.
    expect(isProtectedPath(".workspace-md/wallpaper/.env")).toBe(true);
    expect(isProtectedPath(".workspace-md/wallpaper/deploy.sh")).toBe(true);
  });

  it("waives only the root-dot rule for the archive, not the rest", () => {
    // Archiving must not become a way to reach anything otherwise off limits.
    expect(isProtectedPath(".archive/deploy.sh")).toBe(true);
    expect(isProtectedPath(".archive/ci.yml")).toBe(true);
    expect(isProtectedPath(".archive/package.json")).toBe(true);
    expect(isProtectedPath(".archive/Dockerfile")).toBe(true);
    expect(isProtectedPath(".archive/.env")).toBe(true);
  });

  it("protects other root dot-dirs whose name merely starts the same", () => {
    expect(isProtectedPath(".archived/note.md")).toBe(true);
    expect(isProtectedPath(".archive-old/note.md")).toBe(true);
  });
});

describe("the template folder's carve-out", () => {
  it("opens exactly the template folder inside the config directory", () => {
    expect(isProtectedPath(".workspace-md/template/Daily.md")).toBe(false);
    // Everything else under there is the workspace's own, and stays shut.
    expect(isProtectedPath(".workspace-md/settings.json")).toBe(true);
    expect(isProtectedPath(".workspace-md/appearance.json")).toBe(true);
    expect(isProtectedPath(".workspace-md/templates/Daily.md")).toBe(true);
  });

  it("keeps the rules that are not about the leading dot", () => {
    expect(isProtectedPath(".workspace-md/template/.env")).toBe(true);
    expect(isProtectedPath(".workspace-md/template/deploy.sh")).toBe(true);
  });

  it("shuts the folders templates used to live in", () => {
    // They are carried across on the workspace's next open, so nothing is
    // stranded there — and one writable template folder is the whole rule.
    expect(isProtectedPath(".template/Daily.md")).toBe(true);
    expect(isProtectedPath(".websidian/template/Daily.md")).toBe(true);
    expect(isProtectedPath(".websidian/settings.json")).toBe(true);
  });
});
