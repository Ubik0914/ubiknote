import { describe, expect, it } from "vitest";

import {
  buildSearchRegex,
  groupMatchesByFile,
  searchDocuments,
  type SearchOptions,
  type WorkspaceSearchDocument,
} from "@/lib/workspace/search";

const PLAIN: SearchOptions = {
  caseSensitive: false,
  wholeWord: false,
  mode: "plain",
};

const docs: WorkspaceSearchDocument[] = [
  {
    path: "docs/editor.md",
    fileName: "editor.md",
    content: "dirty state matters\nThe Editor is careful\npayment token here",
  },
  {
    path: "specs/payment.md",
    fileName: "payment.md",
    content: "payment flow\nno match on this line\nPayment again",
  },
];

describe("buildSearchRegex", () => {
  it("returns null (no error) for an empty query", () => {
    expect(buildSearchRegex("", PLAIN)).toEqual({ regex: null });
  });

  it("escapes regex metacharacters in plain mode", () => {
    const { regex } = buildSearchRegex("a.b", PLAIN);
    expect(regex?.test("axb")).toBe(false);
    expect(regex?.test("a.b")).toBe(true);
  });

  it("reports invalid regex instead of throwing", () => {
    const { regex, error } = buildSearchRegex("(", { ...PLAIN, mode: "regexp" });
    expect(regex).toBeNull();
    expect(error).toBeTruthy();
  });

  it("honors case sensitivity", () => {
    const ci = buildSearchRegex("payment", PLAIN).regex;
    expect(ci?.test("Payment")).toBe(true);
    const cs = buildSearchRegex("payment", { ...PLAIN, caseSensitive: true }).regex;
    expect(cs?.test("Payment")).toBe(false);
  });
});

describe("searchDocuments", () => {
  it("returns no matches for an empty query (never searches)", () => {
    const res = searchDocuments(docs, "", PLAIN);
    expect(res.matches).toHaveLength(0);
    expect(res.fileCount).toBe(0);
  });

  it("finds case-insensitive matches across files with line numbers", () => {
    const res = searchDocuments(docs, "payment", PLAIN);
    // editor.md line 3, payment.md lines 1 and 3.
    expect(res.matches).toHaveLength(3);
    expect(res.fileCount).toBe(2);
    const editorMatch = res.matches.find((m) => m.path === "docs/editor.md");
    expect(editorMatch?.line).toBe(3);
    expect(editorMatch?.column).toBe(1);
    expect(editorMatch?.matchStart).toBe(0);
    expect(editorMatch?.matchEnd).toBe(7);
  });

  it("respects whole-word matching", () => {
    const wordDocs: WorkspaceSearchDocument[] = [
      { path: "a.md", fileName: "a.md", content: "cat category cats" },
    ];
    const res = searchDocuments(wordDocs, "cat", { ...PLAIN, wholeWord: true });
    expect(res.matches).toHaveLength(1);
    expect(res.matches[0].column).toBe(1);
  });

  it("supports regexp mode", () => {
    const res = searchDocuments(docs, "Pay\\w+", {
      ...PLAIN,
      mode: "regexp",
      caseSensitive: true,
    });
    // Only the capital-P "Payment" on payment.md line 3.
    expect(res.matches).toHaveLength(1);
    expect(res.matches[0].path).toBe("specs/payment.md");
    expect(res.matches[0].line).toBe(3);
  });

  it("does not hang on zero-width regex matches", () => {
    const res = searchDocuments(docs, "x*", { ...PLAIN, mode: "regexp" });
    // Terminates and produces a bounded number of matches.
    expect(res.matches.length).toBeGreaterThan(0);
    expect(res.matches.length).toBeLessThan(2001);
  });

  it("returns a regex error without matches for invalid patterns", () => {
    const res = searchDocuments(docs, "(", { ...PLAIN, mode: "regexp" });
    expect(res.matches).toHaveLength(0);
    expect(res.error).toBeTruthy();
  });
});

describe("groupMatchesByFile", () => {
  it("groups matches by path preserving order", () => {
    const res = searchDocuments(docs, "payment", PLAIN);
    const groups = groupMatchesByFile(res.matches);
    expect(groups.map((g) => g.path)).toEqual([
      "docs/editor.md",
      "specs/payment.md",
    ]);
    expect(groups[1].matches).toHaveLength(2);
  });
});
