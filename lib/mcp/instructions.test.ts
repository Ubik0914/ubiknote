import { describe, expect, it } from "vitest";

import {
  MAX_RULES_BYTES,
  RULES_SOURCES,
  frameRules,
  pickRules,
  trimToBudget,
} from "@/lib/mcp/instructions";

const RULES = RULES_SOURCES[0];

describe("pickRules", () => {
  it("finds nothing in an empty workspace", () => {
    expect(pickRules(new Map())).toBeNull();
  });

  it("prefers the file written for this over the ones shared with other tools", () => {
    const files = new Map([
      [RULES, "own rules"],
      ["AGENTS.md", "agents"],
      ["CLAUDE.md", "claude"],
    ]);
    expect(pickRules(files)).toEqual({ path: RULES, text: "own rules" });
  });

  it("falls through to AGENTS.md, then CLAUDE.md", () => {
    expect(pickRules(new Map([["AGENTS.md", "a"], ["CLAUDE.md", "c"]]))?.path).toBe(
      "AGENTS.md",
    );
    expect(pickRules(new Map([["CLAUDE.md", "c"]]))?.path).toBe("CLAUDE.md");
  });

  it("treats a blank file as no file, rather than as empty rules", () => {
    const files = new Map([
      [RULES, "   \n\n"],
      ["CLAUDE.md", "the real ones"],
    ]);
    expect(pickRules(files)).toEqual({ path: "CLAUDE.md", text: "the real ones" });
  });

  it("ignores a file that is not one of the sources", () => {
    expect(pickRules(new Map([["README.md", "not rules"]]))).toBeNull();
  });
});

describe("trimToBudget", () => {
  it("leaves something that already fits alone", () => {
    expect(trimToBudget("short", 100)).toEqual({ text: "short", trimmed: false });
  });

  it("cuts on a line boundary, never mid-rule", () => {
    const text = ["aaaa", "bbbb", "cccc"].join("\n");
    const out = trimToBudget(text, 11);
    expect(out).toEqual({ text: "aaaa\nbbbb", trimmed: true });
  });

  it("counts bytes, not characters", () => {
    // Three-byte characters: six of them are 18 bytes, over a 10-byte budget.
    const out = trimToBudget("あいうえおか", 10);
    expect(out.trimmed).toBe(true);
    expect(Buffer.byteLength(out.text, "utf-8")).toBeLessThanOrEqual(10);
  });

  it("still returns something when one line is longer than the whole budget", () => {
    const out = trimToBudget("x".repeat(50), 10);
    expect(out).toEqual({ text: "x".repeat(10), trimmed: true });
  });

  it("does not split a multi-byte character on a hard cut", () => {
    const out = trimToBudget("あ".repeat(10), 8);
    // Two whole characters fit in eight bytes; a third would be nine.
    expect(out.text).toBe("ああ");
  });
});

describe("frameRules", () => {
  it("says where the rules came from, and includes them", () => {
    const framed = frameRules("CLAUDE.md", "- notes are named in Japanese");
    expect(framed).toContain("`CLAUDE.md`");
    expect(framed).toContain("- notes are named in Japanese");
  });

  it("says the conversation outranks them", () => {
    // A vault's CLAUDE.md can read as an order ("merge without asking"); the
    // frame is what keeps it a convention.
    expect(frameRules("CLAUDE.md", "x")).toContain("comes first");
  });

  it("notes a trim, and only when it trimmed", () => {
    expect(frameRules("CLAUDE.md", "short")).not.toContain("Trimmed");
    expect(frameRules("CLAUDE.md", "x\n".repeat(MAX_RULES_BYTES))).toContain("Trimmed");
  });

  it("stays within the budget plus its own frame", () => {
    const framed = frameRules("CLAUDE.md", "y\n".repeat(MAX_RULES_BYTES));
    expect(Buffer.byteLength(framed, "utf-8")).toBeLessThan(MAX_RULES_BYTES + 1024);
  });
});
