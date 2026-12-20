import { describe, expect, it } from "vitest";

import { dateOptions, dayLink, parseTime, parseTypedDate } from "@/lib/markdown/at-dates";

const NOW = new Date(2026, 11, 14, 10, 0); // 2026-12-14, local

describe("dateOptions", () => {
  it("offers today, tomorrow and yesterday for a bare @", () => {
    expect(dateOptions("", NOW, "").map((o) => [o.label, o.insert])).toEqual([
      ["今日", "[[2026-12-14]]"],
      ["明日", "[[2026-12-15]]"],
      ["昨日", "[[2026-12-13]]"],
    ]);
  });

  it("matches words in either language, by prefix", () => {
    expect(dateOptions("to", NOW, "").map((o) => o.label)).toEqual(["今日", "明日"]);
    expect(dateOptions("あさ", NOW, "").map((o) => o.detail)).toEqual(["2026-12-16"]);
    expect(dateOptions("明日", NOW, "").map((o) => o.detail)).toEqual(["2026-12-15"]);
  });

  it("reads a typed date", () => {
    expect(dateOptions("2027/1/5", NOW, "")[0].insert).toBe("[[2027-01-05]]");
    expect(dateOptions("12-24", NOW, "")[0].detail).toBe("2026-12-24");
    expect(dateOptions("2026-02-30", NOW, "")).toEqual([]);
  });

  it("links to the daily note where there is a format", () => {
    expect(dateOptions("明日", NOW, "日次/{{date:YYYY}}/{{date:YYYY-MM-DD}}.md")[0].insert).toBe(
      "[[日次/2026/2026-12-15|2026-12-15]]",
    );
  });

  it("adds a reminder for a time", () => {
    const [o] = dateOptions("明日 9:00", NOW, "");
    expect(o.insert).toBe("[[2026-12-15]] ⏰09:00");
    expect(o.reminder).toEqual({ date: "2026-12-15", time: "09:00" });
    expect(dateOptions("明日 25:00", NOW, "")).toEqual([]);
  });

  it("names no day for an ordinary note query", () => {
    expect(dateOptions("Project", NOW, "")).toEqual([]);
  });
});

describe("helpers", () => {
  it("parses times and dates strictly", () => {
    expect(parseTime("7:05")).toBe("07:05");
    expect(parseTime("7")).toBeNull();
    expect(parseTypedDate("13/1", NOW)).toBeNull();
  });
  it("writes a plain date link when the daily path is the date itself", () => {
    expect(dayLink(NOW, "{{date:YYYY-MM-DD}}.md")).toBe("[[2026-12-14]]");
  });
});
