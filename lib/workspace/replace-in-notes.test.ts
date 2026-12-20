import { describe, expect, it } from "vitest";

import {
  buildPattern,
  formatChanges,
  replaceInNote,
  underFolder,
  type NoteChange,
} from "@/lib/workspace/replace-in-notes";

function pattern(find: string, regex = false): RegExp {
  const built = buildPattern(find, { regex });
  if ("error" in built) throw new Error(built.error);
  return built;
}

describe("buildPattern", () => {
  it("takes plain text literally, punctuation and all", () => {
    const re = pattern("a.b");
    expect(re.test("a.b")).toBe(true);
    expect("axb".replace(new RegExp(re.source, re.flags), "!")).toBe("axb");
  });

  it("takes a regular expression as written", () => {
    const re = pattern("#(\\w+)/old", true);
    expect("#tag/old".replace(new RegExp(re.source, re.flags), "#$1/new")).toBe("#tag/new");
  });

  it("is global and multiline, because a conversion means every line", () => {
    expect(pattern("x").flags).toBe("gm");
  });

  it("refuses an empty find, a pattern that will not compile, and an essay", () => {
    expect(buildPattern("")).toEqual({ error: "find must not be empty" });
    expect(buildPattern("(", { regex: true })).toMatchObject({
      error: expect.stringContaining("not a valid regular expression"),
    });
    expect(buildPattern("x".repeat(600), { maxLength: 500 })).toEqual({
      error: "find is too long (max 500 characters)",
    });
  });
});

describe("replaceInNote", () => {
  it("replaces every occurrence and counts them", () => {
    const change = replaceInNote("A.md", "one two one two one", pattern("one"), "1");
    expect(change?.content).toBe("1 two 1 two 1");
    expect(change?.count).toBe(3);
  });

  it("carries backreferences through", () => {
    const change = replaceInNote(
      "A.md",
      "see [[Notes/Thing]] and [[Other]]",
      pattern("\\[\\[([^\\]]+)\\]\\]", true),
      "<$1>",
    );
    expect(change?.content).toBe("see <Notes/Thing> and <Other>");
    expect(change?.count).toBe(2);
  });

  it("deletes the match when the replacement is empty", () => {
    const change = replaceInNote("A.md", "keep #drop me", pattern("#drop "), "");
    expect(change?.content).toBe("keep me");
  });

  it("says nothing happened when nothing matched", () => {
    expect(replaceInNote("A.md", "body", pattern("absent"), "x")).toBeNull();
  });

  it("says nothing happened when the match replaces itself", () => {
    // Running the same conversion twice must not rewrite the vault with the
    // bytes it already has.
    expect(replaceInNote("A.md", "#new", pattern("#new"), "#new")).toBeNull();
  });

  it("starts each note at its beginning", () => {
    // A global regex carries lastIndex; one shared across notes would skip the
    // start of every note after the first.
    const re = pattern("x");
    expect(replaceInNote("A.md", "x x x", re, "y")?.count).toBe(3);
    expect(replaceInNote("B.md", "x x x", re, "y")?.count).toBe(3);
  });

  it("quotes the first match in context, on one line", () => {
    const change = replaceInNote(
      "A.md",
      "intro\n\n## Heading\nbody with #tag in it\n",
      pattern("#tag"),
      "#other",
    );
    expect(change?.sample).toContain("#tag");
    expect(change?.sample).not.toContain("\n");
  });
});

describe("underFolder", () => {
  it("is the whole workspace when empty", () => {
    expect(underFolder("A.md", "")).toBe(true);
    expect(underFolder("deep/A.md", "")).toBe(true);
  });

  it("matches a folder, not a prefix of a name", () => {
    expect(underFolder("Notes/A.md", "Notes")).toBe(true);
    expect(underFolder("Notes/sub/A.md", "Notes")).toBe(true);
    expect(underFolder("NotesOld/A.md", "Notes")).toBe(false);
    expect(underFolder("A.md", "Notes")).toBe(false);
  });

  it("ignores stray slashes on the folder", () => {
    expect(underFolder("Notes/A.md", "/Notes/")).toBe(true);
  });
});

describe("formatChanges", () => {
  const change = (path: string, count: number): NoteChange => ({
    path,
    content: "x",
    count,
    sample: "…sample…",
  });

  it("reports a miss with what it looked at", () => {
    expect(
      formatChanges([], { dryRun: true, scanned: 12, truncated: false, maxFiles: 400 }),
    ).toBe("Nothing matched in 12 notes.");
  });

  it("says where it stopped looking", () => {
    expect(
      formatChanges([], { dryRun: true, scanned: 400, truncated: true, maxFiles: 400 }),
    ).toContain("Only the first 400");
  });

  it("counts occurrences and notes, and names each file", () => {
    const text = formatChanges([change("A.md", 2), change("B.md", 1)], {
      dryRun: false,
      scanned: 10,
      truncated: false,
      maxFiles: 400,
    });
    expect(text).toContain("Replaced 3 occurrences in 2 of 10 notes.");
    expect(text).toContain("A.md (2)");
    expect(text).toContain("B.md (1)");
  });

  it("speaks in the conditional for a dry run", () => {
    const text = formatChanges([change("A.md", 1)], {
      dryRun: true,
      scanned: 1,
      truncated: false,
      maxFiles: 400,
    });
    expect(text).toContain("Would replace");
  });

  it("stops listing after twenty and says how many are left", () => {
    const many = Array.from({ length: 25 }, (_, i) => change(`N${i}.md`, 1));
    const text = formatChanges(many, {
      dryRun: true,
      scanned: 25,
      truncated: false,
      maxFiles: 400,
    });
    expect(text).toContain("…and 5 more");
    expect(text.split("\n").length).toBe(22); // head + 20 + the tail line
  });
});
