import { describe, expect, it } from "vitest";

import { dailyNoteAction, dailyNotePath } from "@/lib/workspace/daily-note";

// A fixed local afternoon, so the day cannot flip under the test the way it
// would at either end of a UTC day.
const AT = new Date(2026, 9, 13, 14, 30);

describe("dailyNotePath", () => {
  it("files the day the way the format asks", () => {
    expect(dailyNotePath("日次/{{date:YYYY}}/{{date:YYYY-MM-DD}}.md", AT)).toEqual({
      ok: true,
      path: "日次/2026/2026-10-13.md",
    });
    expect(dailyNotePath("Journal/{{date:YYYY-MM}}/{{date:DD}}.md", AT)).toEqual({
      ok: true,
      path: "Journal/2026-10/13.md",
    });
    // The bare token keeps template-vars' own default format.
    expect(dailyNotePath("{{date}}.md", AT)).toEqual({ ok: true, path: "2026-10-13.md" });
  });

  it("is off when nothing is configured", () => {
    expect(dailyNotePath("", AT)).toEqual({ ok: false, problem: "unset" });
    expect(dailyNotePath("   ", AT)).toEqual({ ok: false, problem: "unset" });
  });

  it("tidies the separators a hand-written format collects", () => {
    expect(dailyNotePath("日次//{{date:YYYY}}/ /x.md", AT)).toEqual({
      ok: true,
      path: "日次/2026/x.md",
    });
    expect(dailyNotePath("/日次/{{date}}.md", AT)).toEqual({
      ok: false,
      problem: "escapes",
    });
  });

  it("refuses a path that leaves the workspace", () => {
    expect(dailyNotePath("../outside/{{date}}.md", AT)).toEqual({
      ok: false,
      problem: "escapes",
    });
  });

  it("refuses anything that is not a note", () => {
    expect(dailyNotePath("日次/{{date}}", AT)).toEqual({
      ok: false,
      problem: "not-markdown",
    });
    expect(dailyNotePath("日次/{{date}}.txt", AT)).toEqual({
      ok: false,
      problem: "not-markdown",
    });
  });

  it("leaves an unknown token alone rather than deleting it", () => {
    // template-vars' rule, inherited: a format with a mistake shows the
    // mistake instead of quietly filing the note somewhere else.
    expect(dailyNotePath("{{nope}}/{{date}}.md", AT)).toEqual({
      ok: true,
      path: "{{nope}}/2026-10-13.md",
    });
  });
});

describe("dailyNoteAction", () => {
  const format = "日次/{{date:YYYY}}/{{date:YYYY-MM-DD}}.md";

  it("opens the note when the workspace already has it", () => {
    expect(
      dailyNoteAction({ format, paths: ["日次/2026/2026-10-13.md", "x.md"], now: AT }),
    ).toEqual({ kind: "open", path: "日次/2026/2026-10-13.md" });
  });

  it("starts a draft when it does not, carrying the template", () => {
    expect(
      dailyNoteAction({
        format,
        paths: ["x.md"],
        template: ".workspace-md/template/Daily.md",
        now: AT,
      }),
    ).toEqual({
      kind: "create",
      path: "日次/2026/2026-10-13.md",
      template: ".workspace-md/template/Daily.md",
    });
  });

  it("creates nothing merely by being asked where today's note is", () => {
    const paths = ["x.md"];
    dailyNoteAction({ format, paths, now: AT });
    expect(paths).toEqual(["x.md"]);
  });

  it("says why when the format cannot be used", () => {
    expect(dailyNoteAction({ format: "", paths: [], now: AT })).toEqual({
      kind: "unavailable",
      problem: "unset",
    });
  });
});
