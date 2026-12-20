import { describe, expect, it } from "vitest";

import { linkMention, mentionsIn } from "@/lib/workspace/mentions";

describe("mentionsIn", () => {
  it("finds the name as a whole word, case-insensitively, once per line", () => {
    const found = mentionsIn("a.md", "We use React here.\nreact and React again\nReactive is not it", ["React"]);
    expect(found.map((m) => [m.line, m.match])).toEqual([
      [1, "React"],
      [2, "react"],
    ]);
  });

  it("skips links, code, URLs, frontmatter and code blocks", () => {
    const content = [
      "---",
      "title: React",
      "---",
      "[[React]] and [React](x) and `React` and https://react.dev/React",
      "```",
      "React",
      "```",
      "plain React",
    ].join("\n");
    expect(mentionsIn("a.md", content, ["React"]).map((m) => m.line)).toEqual([8]);
  });

  it("matches inside Japanese text, which has no spaces", () => {
    expect(mentionsIn("a.md", "今日はUbikNoteを使った", ["UbikNote"])).toHaveLength(1);
    expect(mentionsIn("a.md", "議事録を見る", ["議事録"])).toHaveLength(1);
  });

  it("ignores names too short to tell from ordinary words", () => {
    expect(mentionsIn("a.md", "go to it", ["go"])).toEqual([]);
  });

  it("checks aliases too", () => {
    expect(mentionsIn("a.md", "I like JS a lot", ["JavaScript", "JS"])).toEqual([]);
    expect(mentionsIn("a.md", "I like ECMAScript", ["JavaScript", "ECMAScript"])[0].match).toBe("ECMAScript");
  });
});

describe("linkMention", () => {
  const content = "first\nWe use react daily.\nlast";
  const [m] = mentionsIn("a.md", content, ["React"]);

  it("links the mention, keeping how it was written", () => {
    expect(linkMention(content, m, "React")).toBe("first\nWe use [[React|react]] daily.\nlast");
  });

  it("writes a bare link when the case matches", () => {
    const [exact] = mentionsIn("a.md", "We use React.", ["React"]);
    expect(linkMention("We use React.", exact, "React")).toBe("We use [[React]].");
  });

  it("refuses when the line has changed", () => {
    expect(linkMention("first\nWe now use Vue.\nlast", m, "React")).toBeNull();
    expect(linkMention("first\nWe use [[React|react]] daily.\nlast", m, "React")).toBeNull();
  });
});
