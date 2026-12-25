import { describe, expect, it } from "vitest";

import { applyFrontmatter, parseFrontmatter } from "./frontmatter";
import { setFrontmatterKey } from "./frontmatter-key";
import { setNoteIcon } from "./note-icon";
import { stripFrontmatter, strippedLineCount, transformWikiSyntax } from "./transform";

const ctx = { owner: "o", repo: "r", ref: "main", allPaths: [] };

describe("a note that opens with --- and never closes it", () => {
  const raw = "---\n\n## type: 未整理\n\n| 列 | 値 |\n| --- | --- |\n| a | 1 |\n\n## 次\n";

  it("is shown whole", () => {
    expect(stripFrontmatter(raw)).toBe(raw);
    expect(strippedLineCount(raw)).toBe(0);
    expect(transformWikiSyntax(raw, ctx)).toBe(raw);
  });

  it("is not cut at a table's --- | --- row", () => {
    const table = "---\n\n## 表\n\n列 | 値\n--- | ---\na | 1\n";
    expect(transformWikiSyntax(table, ctx)).toBe(table);
    expect(strippedLineCount(table)).toBe(0);
  });

  it("keeps every line when a property, icon or colour is written to it", () => {
    expect(parseFrontmatter(raw)).toEqual({ hasBlock: false, editable: true, fields: [] });
    for (const next of [
      setFrontmatterKey(raw, "color", "blue"),
      setNoteIcon(raw, "📝"),
      applyFrontmatter(raw, [{ key: "type", kind: "text", value: "メモ" }]),
    ]) {
      expect(next.endsWith(raw)).toBe(true);
      expect(stripFrontmatter(next).trimStart()).toBe(raw);
    }
  });
});

describe("stripFrontmatter", () => {
  it("cuts a closed block, whatever its line endings", () => {
    expect(stripFrontmatter("---\na: 1\n---\n本文\n")).toBe("本文\n");
    expect(stripFrontmatter("---\r\na: 1\r\n---\r\n本文")).toBe("本文");
    expect(stripFrontmatter("---\na: 1\n--- \n本文")).toBe("本文");
    expect(stripFrontmatter("---\na: 1\n---")).toBe("");
  });
});
