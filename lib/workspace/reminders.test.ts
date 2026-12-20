import { describe, expect, it } from "vitest";

import { remindersDue, remindersIn } from "@/lib/workspace/reminders";

describe("remindersIn", () => {
  it("reads a reminder and what it is about", () => {
    const [r] = remindersIn("Work/Plan.md", "# Plan\n- [ ] 資料を送る [[日次/2026/2026-12-20|2026-12-20]] ⏰09:00\n");
    expect(r.text).toBe("資料を送る");
    expect(r.line).toBe(2);
    expect(r.at).toEqual(new Date(2026, 11, 20, 9, 0));
  });

  it("reads a plain date link, and falls back to the note's name", () => {
    const [r] = remindersIn("Inbox/Call.md", "[[2026-12-20]] ⏰18:30");
    expect(r.text).toBe("Call");
    expect(r.at).toEqual(new Date(2026, 11, 20, 18, 30));
  });

  it("ignores code, links that are not days, and impossible times", () => {
    expect(
      remindersIn("a.md", "```\n[[2026-12-20]] ⏰09:00\n```\n[[Some note]] ⏰09:00\n[[2026-12-20]] ⏰24:00"),
    ).toEqual([]);
  });
});

describe("remindersDue", () => {
  it("keeps the window and orders by time", () => {
    const notes = [
      { path: "a.md", content: "late [[2026-12-20]] ⏰18:00\nearly [[2026-12-20]] ⏰08:00" },
      { path: "b.md", content: "past [[2026-12-01]] ⏰08:00" },
    ];
    const due = remindersDue(notes, new Date(2026, 11, 20, 0, 0), new Date(2026, 11, 21, 0, 0));
    expect(due.map((r) => r.text)).toEqual(["early", "late"]);
  });
});
