import { describe, expect, it } from "vitest";

import { noteColor, noteColorClass } from "@/lib/markdown/note-color";

describe("noteColor", () => {
  it("reads a frontmatter colour", () => {
    expect(noteColor("---\ncolor: yellow\n---\nbody")).toBe("yellow");
  });

  it("accepts the British spelling and quotes, and ignores case", () => {
    expect(noteColor("---\ncolour: 'Blue'\n---\n")).toBe("blue");
    expect(noteColor('---\ncolor: "GREEN"\n---\n')).toBe("green");
  });

  it("maps the spellings that mean the same colour", () => {
    expect(noteColor("---\ncolor: grey\n---\n")).toBe("gray");
    expect(noteColor("---\ncolor: violet\n---\n")).toBe("purple");
  });

  it("ignores a colour it does not know, rather than passing it through", () => {
    // The value reaches a class name, so anything unrecognised — a hex, a CSS
    // function, an injection attempt — has to come back null.
    expect(noteColor("---\ncolor: #ff0000\n---\n")).toBeNull();
    expect(noteColor("---\ncolor: red; background: url(x)\n---\n")).toBeNull();
    expect(noteColor("---\ncolor: chartreuse\n---\n")).toBeNull();
  });

  it("is null without frontmatter, without the key, or with an empty value", () => {
    expect(noteColor("# Just a note\n")).toBeNull();
    expect(noteColor("---\ntitle: A\n---\n")).toBeNull();
    expect(noteColor("---\ncolor:\n---\n")).toBeNull();
  });

  it("does not read a `color:` line from the body", () => {
    expect(noteColor("# Note\n\ncolor: yellow\n")).toBeNull();
  });
});

describe("noteColorClass", () => {
  it("names the tint classes", () => {
    expect(noteColorClass("teal")).toBe("wsd-note-tint wsd-note-tint-teal");
  });

  it("is null for a note with no colour", () => {
    expect(noteColorClass(null)).toBeNull();
  });
});
