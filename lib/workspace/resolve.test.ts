import { describe, expect, it } from "vitest";

import { resolveAssetTarget, resolveNoteTarget } from "@/lib/workspace/resolve";

// The resolver answers from an index now rather than scanning the list per
// link. These pin it to what the scan returned — the first matching path, in
// list order — including the cases where more than one path could answer.

function scanNote(target: string, allPaths: string[]): string | null {
  const hash = target.trim().indexOf("#");
  const clean = hash >= 0 ? target.trim().slice(0, hash) : target.trim();
  if (!clean) return null;
  const withMd = clean.toLowerCase().endsWith(".md") ? clean : `${clean}.md`;
  const base = (p: string) => p.split("/").pop() ?? p;
  return (
    allPaths.find((p) => p.toLowerCase() === withMd.toLowerCase()) ??
    allPaths.find((p) => p.toLowerCase().endsWith(".md") && base(p).toLowerCase() === base(withMd).toLowerCase()) ??
    null
  );
}

const PATHS = [
  "Inbox/Idea.md",
  "Projects/Idea.md",
  "idea.md",
  "Docs/Guide.MD",
  "img/diagram.png",
  "Other/diagram.png",
  "Notes/Plan.md",
  "notes/plan.md",
];

describe("resolveNoteTarget", () => {
  it.each([
    "Idea",
    "idea",
    "Projects/Idea",
    "projects/idea.md",
    "Guide",
    "guide.md",
    "Plan",
    "notes/plan",
    "Idea#Heading",
    "Missing",
    "  Idea  ",
    "#only-anchor",
    "",
  ])("answers %j as the linear scan did", (target) => {
    expect(resolveNoteTarget(target, PATHS)).toBe(scanNote(target, PATHS));
  });

  it("follows a list that has grown since it was indexed", () => {
    const paths = ["A.md"];
    expect(resolveNoteTarget("B", paths)).toBeNull();
    paths.push("Sub/B.md");
    expect(resolveNoteTarget("B", paths)).toBe("Sub/B.md");
  });

  it("keeps each list's answers to itself", () => {
    expect(resolveNoteTarget("Idea", ["x/Idea.md"])).toBe("x/Idea.md");
    expect(resolveNoteTarget("Idea", ["y/Idea.md"])).toBe("y/Idea.md");
  });
});

describe("resolveAssetTarget", () => {
  it("takes an exact path first, then the first file with that name", () => {
    expect(resolveAssetTarget("Other/diagram.png", PATHS)).toBe("Other/diagram.png");
    expect(resolveAssetTarget("diagram.png", PATHS)).toBe("img/diagram.png");
    expect(resolveAssetTarget("DIAGRAM.PNG", PATHS)).toBe("img/diagram.png");
    expect(resolveAssetTarget("none.png", PATHS)).toBeNull();
    expect(resolveAssetTarget("  ", PATHS)).toBeNull();
  });
});
