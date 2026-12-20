import { describe, expect, it } from "vitest";

import { noteTypes, typeFromQuery, typeSeed } from "@/lib/workspace/note-types";
import { TEMPLATE_DIR } from "@/lib/workspace/templates";

const note = (path: string, fm: string, body = "") => ({ path, content: `---\n${fm}\n---\n${body}` });

describe("noteTypes", () => {
  const notes = [
    note("Books/A.md", "type: 本\nauthor: X\nstatus: 読了\ntags: [a, b]"),
    note("Books/B.md", "type: 本\nauthor: Y"),
    note("Inbox/C.md", "type: 本\nrating: 4"),
    note("People/Ann.md", "type: 人物\ncompany: Z"),
    note("Plain.md", "title: no type"),
    note(".archive/Old.md", "type: 本"),
    note(`${TEMPLATE_DIR}/meeting.md`, "type: 会議\ndate:"),
  ];

  it("groups notes by their frontmatter type, largest first", () => {
    const types = noteTypes(notes);
    expect(types.map((t) => [t.name, t.notes.length])).toEqual([
      ["本", 3],
      ["人物", 1],
      ["会議", 0],
    ]);
  });

  it("takes the most used keys as columns and the usual folder for new notes", () => {
    const book = noteTypes(notes)[0];
    expect(book.columns.slice(0, 1)).toEqual(["author"]);
    expect(book.columns).toContain("tags");
    expect(book.columns).not.toContain("type");
    expect(book.folder).toBe("Books");
    expect(book.notes[0].fields.tags).toBe("a, b");
  });

  it("finds a kind's template by its type", () => {
    const meeting = noteTypes(notes).find((t) => t.name === "会議")!;
    expect(meeting.template).toBe(`${TEMPLATE_DIR}/meeting.md`);
  });
});

describe("seed and query", () => {
  it("starts a note of a kind with its type", () => {
    expect(typeSeed("本")).toBe("---\ntype: 本\n---\n\n");
    expect(typeSeed("a: b")).toBe('---\ntype: "a: b"\n---\n\n');
  });
  it("accepts only a short, one-line type", () => {
    expect(typeFromQuery(" 本 ")).toBe("本");
    expect(typeFromQuery("a\nb")).toBeNull();
    expect(typeFromQuery(["x"])).toBeNull();
  });
});
