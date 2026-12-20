import { describe, expect, it } from "vitest";

import {
  DEFAULT_COMMIT_MESSAGE,
  commitMessage,
} from "@/lib/workspace/commit-message";

const AT = new Date(2026, 9, 19, 14, 30);
const note = { action: "Update" as const, path: "日次/2026/2026-10-19.md", now: AT };

describe("commitMessage", () => {
  it("says what it always said when nothing is configured", () => {
    expect(commitMessage("", note)).toBe("Update 日次/2026/2026-10-19.md");
    expect(commitMessage("   ", { ...note, action: "Create" })).toBe(
      "Create 日次/2026/2026-10-19.md",
    );
    expect(commitMessage(DEFAULT_COMMIT_MESSAGE, note)).toBe(
      "Update 日次/2026/2026-10-19.md",
    );
  });

  it("knows the three things only a save knows", () => {
    expect(commitMessage("{{action}} · {{name}} · {{path}}", note)).toBe(
      "Update · 2026-10-19 · 日次/2026/2026-10-19.md",
    );
  });

  it("takes a name at the workspace root, where there is no folder", () => {
    expect(commitMessage("{{name}} in [{{folder}}]", { ...note, path: "README.md" })).toBe(
      "README in []",
    );
  });

  it("speaks the workspace's existing vocabulary", () => {
    expect(commitMessage("notes({{folder}}): {{action}} {{name}}", note)).toBe(
      "notes(日次/2026): Update 2026-10-19",
    );
    expect(commitMessage("{{date:YYYY-MM-DD}} {{action}} {{name}}", note)).toBe(
      "2026-10-19 Update 2026-10-19",
    );
  });

  it("leaves a mistake visible rather than committing a hole", () => {
    expect(commitMessage("{{author}}: {{action}}", note)).toBe("{{author}}: Update");
  });

  it("falls back rather than committing an empty subject", () => {
    // A format of nothing but {{folder}}, on a note at the root: it expands
    // to "" and git would take an empty subject without complaint.
    expect(commitMessage("{{folder}}", { ...note, path: "README.md" })).toBe(
      "Update README.md",
    );
  });

  it("is case-insensitive about its own names, like the date ones", () => {
    expect(commitMessage("{{ACTION}} {{Name}}", note)).toBe("Update 2026-10-19");
  });
});
