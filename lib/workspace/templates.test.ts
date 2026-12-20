import { describe, expect, it } from "vitest";

import { isProtectedPath } from "@/lib/workspace/path";
import {
  TEMPLATE_DIR,
  isTemplatePath,
  templateChoices,
} from "@/lib/workspace/templates";

describe("isTemplatePath", () => {
  it("accepts a Markdown file directly inside the folder", () => {
    expect(isTemplatePath(`${TEMPLATE_DIR}/Daily.md`)).toBe(true);
  });

  it.each([
    ["a nested file", `${TEMPLATE_DIR}/work/Daily.md`],
    ["a note outside the folder", "Notes/Daily.md"],
    ["a folder whose name merely starts the same", ".templates/Daily.md"],
    ["a non-Markdown file", `${TEMPLATE_DIR}/notes.txt`],
    ["the folder's own marker file", `${TEMPLATE_DIR}/.md`],
    ["the folder itself", TEMPLATE_DIR],
  ])("rejects %s", (_label, path) => {
    expect(isTemplatePath(path)).toBe(false);
  });
});

describe("templateChoices", () => {
  it("labels a template by its filename, without the extension", () => {
    expect(templateChoices([`${TEMPLATE_DIR}/Meeting notes.md`])).toEqual([
      { path: `${TEMPLATE_DIR}/Meeting notes.md`, label: "Meeting notes" },
    ]);
  });

  it("picks the templates out of a whole workspace", () => {
    const choices = templateChoices([
      "README.md",
      `${TEMPLATE_DIR}/Daily.md`,
      "Work/plan.md",
      `${TEMPLATE_DIR}/Weekly.md`,
      ".archive/old.md",
    ]);
    expect(choices.map((c) => c.label)).toEqual(["Daily", "Weekly"]);
  });

  it("sorts by label for a reader, not by code point", () => {
    // Japanese names are the case this exists for: sorting these by code point
    // puts them in an order nobody reading the menu would predict.
    const choices = templateChoices([
      `${TEMPLATE_DIR}/日報.md`,
      `${TEMPLATE_DIR}/会議.md`,
      `${TEMPLATE_DIR}/Ideas.md`,
    ]);
    expect(choices.map((c) => c.label)).toEqual(["Ideas", "会議", "日報"]);
  });

  it("is empty for a workspace with no template folder", () => {
    expect(templateChoices(["README.md", "Work/plan.md"])).toEqual([]);
  });
});

describe("the template folder's write policy", () => {
  it("is writable, so templates can be edited in the app", () => {
    // The whole point of the carve-out. Without it the folder is read-only
    // like every other root dot-directory, and the only way to add a template
    // is to push one to the repository by hand.
    expect(isProtectedPath(`${TEMPLATE_DIR}/Daily.md`)).toBe(false);
  });

  it("does not open up other root dot-directories", () => {
    expect(isProtectedPath(".github/workflows.md")).toBe(true);
    expect(isProtectedPath(".websidian/settings.md")).toBe(true);
    expect(isProtectedPath(".templates/Daily.md")).toBe(true);
  });

  it("still refuses a dangerous file inside it", () => {
    // Only the root-dot rule is waived; every other check still runs, exactly
    // as it does inside the archive.
    expect(isProtectedPath(`${TEMPLATE_DIR}/deploy.sh`)).toBe(true);
    expect(isProtectedPath(`${TEMPLATE_DIR}/config.yml`)).toBe(true);
    expect(isProtectedPath(`${TEMPLATE_DIR}/.env`)).toBe(true);
  });
});
