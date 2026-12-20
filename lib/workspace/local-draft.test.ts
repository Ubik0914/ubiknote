import { describe, expect, it } from "vitest";

import { localDraftFromQuery } from "@/lib/workspace/local-draft";
import { TEMPLATE_DIR } from "@/lib/workspace/templates";

describe("localDraftFromQuery", () => {
  it("is an unnamed draft at the root with no query", () => {
    expect(localDraftFromQuery({})).toEqual({ path: ".md", inbox: false, template: undefined, type: null });
  });

  it("puts an unnamed draft in the folder it was asked for", () => {
    expect(localDraftFromQuery({ folder: "Projects/A" }).path).toBe("Projects/A/.md");
  });

  it("names an inbox capture with a timestamp, in Inbox by default", () => {
    const draft = localDraftFromQuery({ inbox: "1" });
    expect(draft.inbox).toBe(true);
    expect(draft.path).toMatch(/^Inbox\/.+\.md$/);
    expect(localDraftFromQuery({ inbox: "1", folder: "Log" }).path).toMatch(/^Log\/.+\.md$/);
  });

  it("refuses a folder that climbs out of the workspace", () => {
    expect(localDraftFromQuery({ folder: "../etc" }).path).toBe(".md");
  });

  it("only takes a template from the template folder", () => {
    const inside = `${TEMPLATE_DIR}/Daily.md`;
    expect(localDraftFromQuery({ template: inside }).template).toBe(inside);
    expect(localDraftFromQuery({ template: "Notes/Secret.md" }).template).toBeUndefined();
  });

  it("ignores repeated parameters rather than guessing which one was meant", () => {
    expect(localDraftFromQuery({ folder: ["A", "B"] }).path).toBe(".md");
  });

  it("reads a kind of note to start as (#892)", () => {
    expect(localDraftFromQuery({ type: "本", folder: "Books" })).toMatchObject({ path: "Books/.md", type: "本" });
  });
});
