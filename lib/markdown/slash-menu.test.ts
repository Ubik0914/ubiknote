import { describe, expect, it } from "vitest";

import { minimalChange, turnIntoAfterSlash } from "@/lib/markdown/slash-menu";

describe("turnIntoAfterSlash", () => {
  it("turns a paragraph into a heading and drops the /query", () => {
    const doc = "intro\n\nHello world /h1\n\nend";
    const from = doc.indexOf("/h1");
    expect(turnIntoAfterSlash(doc, from, from + 3, 3, "h1")).toBe("intro\n\n# Hello world\n\nend");
  });

  it("turns a heading back into text", () => {
    const doc = "## Title /text";
    const from = doc.indexOf("/");
    expect(turnIntoAfterSlash(doc, from, doc.length, 1, "text")).toBe("Title");
  });

  it("turns the block the slash is in, as the block menu does", () => {
    const doc = "one\ntwo /ul";
    const from = doc.indexOf("/");
    expect(turnIntoAfterSlash(doc, from, doc.length, 2, "bullet")).toBe("one\n- two");
  });
});

describe("minimalChange", () => {
  it("replaces only what differs", () => {
    expect(minimalChange("a\nHello\nb", "a\n# Hello\nb")).toEqual({ from: 2, to: 2, insert: "# " });
    expect(minimalChange("abc", "abc")).toEqual({ from: 3, to: 3, insert: "" });
  });
});
