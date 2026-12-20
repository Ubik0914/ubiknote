import { describe, expect, it } from "vitest";

import {
  applyFrontmatter,
  parseFrontmatter,
  type FrontmatterField,
} from "@/lib/markdown/frontmatter";

describe("parseFrontmatter", () => {
  it("returns an empty, editable result for a note with no block", () => {
    expect(parseFrontmatter("# Just a body\n")).toEqual({
      hasBlock: false,
      editable: true,
      fields: [],
    });
  });

  it("reads scalars, flow lists, and block lists", () => {
    const raw = [
      "---",
      "title: Hello",
      'icon: "📝"',
      "tags: [a, b]",
      "authors:",
      "  - Alice",
      "  - Bob",
      "---",
      "body",
      "",
    ].join("\n");
    const parsed = parseFrontmatter(raw);
    expect(parsed.hasBlock).toBe(true);
    expect(parsed.editable).toBe(true);
    expect(parsed.fields).toEqual([
      { key: "title", kind: "text", value: "Hello" },
      { key: "icon", kind: "text", value: "📝" },
      { key: "tags", kind: "list", items: ["a", "b"] },
      { key: "authors", kind: "list", items: ["Alice", "Bob"] },
    ]);
  });

  it("treats an empty value as an empty text field", () => {
    const parsed = parseFrontmatter("---\nnote:\n---\nbody\n");
    expect(parsed.editable).toBe(true);
    expect(parsed.fields).toEqual([{ key: "note", kind: "text", value: "" }]);
  });

  it("marks nested maps as not editable", () => {
    const parsed = parseFrontmatter("---\nmeta:\n  nested: 1\n---\nbody\n");
    expect(parsed.editable).toBe(false);
  });

  it("marks comments as not editable", () => {
    const parsed = parseFrontmatter("---\n# a comment\ntitle: x\n---\nbody\n");
    expect(parsed.editable).toBe(false);
  });
});

describe("applyFrontmatter", () => {
  it("creates a block on a note that had none", () => {
    const out = applyFrontmatter("body text\n", [
      { key: "title", kind: "text", value: "Hi" },
    ]);
    expect(out).toBe("---\ntitle: Hi\n---\n\nbody text\n");
  });

  it("drops the block when no fields remain", () => {
    expect(applyFrontmatter("---\ntitle: x\n---\nbody\n", [])).toBe("body\n");
  });

  it("writes lists as block lists and preserves the body", () => {
    const out = applyFrontmatter("---\ntitle: x\n---\nhello\n", [
      { key: "title", kind: "text", value: "x" },
      { key: "tags", kind: "list", items: ["a", "b"] },
    ]);
    expect(out).toBe("---\ntitle: x\ntags:\n  - a\n  - b\n---\nhello\n");
  });

  it("quotes values that would otherwise change meaning", () => {
    const out = applyFrontmatter("", [
      { key: "a", kind: "text", value: "1" },
      { key: "b", kind: "text", value: "true" },
      { key: "c", kind: "text", value: "has: colon" },
      { key: "d", kind: "text", value: "plain text" },
    ]);
    expect(out).toBe('---\na: "1"\nb: "true"\nc: "has: colon"\nd: plain text\n---\n');
  });

  it("ignores fields with a blank key", () => {
    const out = applyFrontmatter("body\n", [
      { key: "", kind: "text", value: "orphan" },
      { key: "keep", kind: "text", value: "kept" },
    ]);
    // A freshly-created block adds a blank line before the body.
    expect(out).toBe("---\nkeep: kept\n---\n\nbody\n");
  });

  it("preserves CRLF line endings", () => {
    const out = applyFrontmatter("---\r\ntitle: x\r\n---\r\nbody\r\n", [
      { key: "title", kind: "text", value: "y" },
    ]);
    expect(out).toBe("---\r\ntitle: y\r\n---\r\nbody\r\n");
  });
});

describe("round-trip idempotency", () => {
  const cases: FrontmatterField[][] = [
    [{ key: "title", kind: "text", value: "Hello world" }],
    [{ key: "tags", kind: "list", items: ["x", "y", "z"] }],
    [
      { key: "a", kind: "text", value: "true" },
      { key: "b", kind: "text", value: "has: colon" },
      { key: "list", kind: "list", items: ["one", "two"] },
    ],
  ];
  it("parse(apply(fields)) === fields", () => {
    for (const fields of cases) {
      const raw = applyFrontmatter("body\n", fields);
      expect(parseFrontmatter(raw).fields).toEqual(fields);
    }
  });
});
