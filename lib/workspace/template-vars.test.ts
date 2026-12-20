import { describe, expect, it } from "vitest";

import { expandTemplate, formatDate } from "@/lib/workspace/template-vars";

// Local time on purpose: the date in a daily note is the one on the wall
// behind the person writing it.
const NOW = new Date(2026, 9, 13, 9, 41, 7); // 2026-10-13 09:41:07

describe("formatDate", () => {
  it("fills the tokens it knows", () => {
    expect(formatDate(NOW, "YYYY-MM-DD HH:mm:ss")).toBe("2026-10-13 09:41:07");
    expect(formatDate(NOW, "YY/MM")).toBe("26/10");
  });

  it("does not eat YYYY as two YYs", () => {
    expect(formatDate(NOW, "YYYY")).toBe("2026");
  });

  it("keeps everything that is not a token", () => {
    expect(formatDate(NOW, "日次/YYYY/YYYY-MM-DD")).toBe("日次/2026/2026-10-13");
  });
});

describe("expandTemplate", () => {
  it("expands the dateless shorthands", () => {
    expect(expandTemplate("# {{date}}", { now: NOW })).toBe("# 2026-10-13");
    expect(expandTemplate("{{time}}", { now: NOW })).toBe("09:41");
    expect(expandTemplate("{{datetime}}", { now: NOW })).toBe("2026-10-13 09:41");
  });

  it("takes a format after a colon", () => {
    expect(expandTemplate("{{date:YYYY/MM}}", { now: NOW })).toBe("2026/10");
    expect(expandTemplate("{{time:HH時mm分}}", { now: NOW })).toBe("09時41分");
  });

  it("tolerates spaces inside the braces", () => {
    expect(expandTemplate("{{ date : YYYY/MM }}", { now: NOW })).toBe("2026/10");
  });

  it("knows the folder the note is going into", () => {
    expect(expandTemplate("in {{folder}}", { folder: "日次/2026" })).toBe("in 日次/2026");
    expect(expandTemplate("in {{folder}}", {})).toBe("in ");
  });

  it("leaves a name it does not know exactly as written", () => {
    // A template with a typo in it should show the typo, not swallow it.
    expect(expandTemplate("{{author}}", { now: NOW })).toBe("{{author}}");
  });

  it("is case-insensitive about the name", () => {
    expect(expandTemplate("{{DATE}}", { now: NOW })).toBe("2026-10-13");
  });

  it("expands every occurrence", () => {
    expect(expandTemplate("{{date}} … {{date}}", { now: NOW })).toBe(
      "2026-10-13 … 2026-10-13",
    );
  });

  it("leaves prose with braces in it alone", () => {
    expect(expandTemplate("use {{ }} for nothing", { now: NOW })).toBe(
      "use {{ }} for nothing",
    );
    expect(expandTemplate("a {{ 1 }} b", { now: NOW })).toBe("a {{ 1 }} b");
  });

  it("returns an empty template unchanged", () => {
    expect(expandTemplate("", { now: NOW })).toBe("");
  });
});
