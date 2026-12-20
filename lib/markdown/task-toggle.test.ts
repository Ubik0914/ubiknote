import { describe, expect, it } from "vitest";

import { toggleTaskLine } from "@/lib/markdown/task-toggle";
import { strippedLineCount } from "@/lib/markdown/transform";

describe("toggleTaskLine", () => {
  const note = ["# Todo", "", "- [ ] buy milk", "- [x] call mum", "  1. [ ] nested", "plain"].join("\n");

  it("ticks an open box and changes nothing else", () => {
    const out = toggleTaskLine(note, 3, true);
    expect(out).toBe(note.replace("- [ ] buy milk", "- [x] buy milk"));
  });

  it("unticks a done box", () => {
    expect(toggleTaskLine(note, 4, false)).toBe(note.replace("- [x] call mum", "- [ ] call mum"));
  });

  it("handles ordered and indented items", () => {
    expect(toggleTaskLine(note, 5, true)).toContain("  1. [x] nested");
  });

  it("handles a task inside a blockquote", () => {
    expect(toggleTaskLine("> - [ ] quoted", 1, true)).toBe("> - [x] quoted");
  });

  it("treats an uppercase X as checked", () => {
    expect(toggleTaskLine("- [X] done", 1, true)).toBe("- [X] done");
    expect(toggleTaskLine("- [X] done", 1, false)).toBe("- [ ] done");
  });

  it("refuses a line that is not a task item", () => {
    expect(toggleTaskLine(note, 1, true)).toBeNull();
    expect(toggleTaskLine(note, 6, true)).toBeNull();
  });

  it("refuses a line past the end, zero, or a fraction", () => {
    expect(toggleTaskLine(note, 99, true)).toBeNull();
    expect(toggleTaskLine(note, 0, true)).toBeNull();
    expect(toggleTaskLine(note, 1.5, true)).toBeNull();
  });

  it("returns the text unchanged when the box is already in that state", () => {
    expect(toggleTaskLine(note, 3, false)).toBe(note);
  });

  it("keeps CRLF line endings", () => {
    const crlf = "- [ ] a\r\n- [ ] b\r\n";
    expect(toggleTaskLine(crlf, 2, true)).toBe("- [ ] a\r\n- [x] b\r\n");
  });

  it("does not touch brackets later on the line", () => {
    expect(toggleTaskLine("- [ ] see [ ] here", 1, true)).toBe("- [x] see [ ] here");
  });
});


describe("strippedLineCount", () => {
  it("counts the frontmatter lines the read view drops", () => {
    expect(strippedLineCount("---\ntitle: a\n---\n- [ ] x")).toBe(3);
    expect(strippedLineCount("- [ ] x")).toBe(0);
  });

  it("lines a rendered task back up with the note", () => {
    const note = "---\ntitle: a\n---\n- [ ] x";
    // The rendered content starts after the frontmatter, so its line 1 is note line 4.
    expect(toggleTaskLine(note, 1 + strippedLineCount(note), true)).toBe("---\ntitle: a\n---\n- [x] x");
  });
});
