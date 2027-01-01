import { describe, expect, it } from "vitest";

import { parseSettingsObject } from "@/lib/axisnote/settings-schema";
import { DEFAULT_PROPERTY_KEYS } from "@/lib/markdown/meta-keys";
import { MARKDOWN_FEATURES } from "@/lib/markdown/registry";
import { MCP_TOOLS } from "@/lib/mcp/tools";
import {
  GUIDE_SYNTAX,
  GUIDE_TOOLS,
  PROPERTY_USES,
  workspaceGuide,
  type GuideInput,
} from "@/lib/workspace/workspace-guide";

// In the DOM project only because the renderer's registry is React.

const guide = (settings: Record<string, unknown> = {}, rest: Partial<GuideInput> = {}) =>
  workspaceGuide({
    settings: parseSettingsObject(settings),
    types: [],
    tags: [],
    templates: [],
    unread: 0,
    ...rest,
  });

describe("the guide keeps up with the app", () => {
  it("covers every renderer feature", () => {
    // Nothing for a writer to know: how an existing notation looks.
    const noNotation = ["table-lists", "highlight"];
    const covered = new Set([...GUIDE_SYNTAX.map((s) => s.feature), ...noNotation]);
    expect(MARKDOWN_FEATURES.map((f) => f.id).filter((id) => !covered.has(id))).toEqual([]);
    const ids = new Set(MARKDOWN_FEATURES.map((f) => f.id));
    expect(GUIDE_SYNTAX.filter((s) => s.feature !== null && !ids.has(s.feature))).toEqual([]);
  });

  it("says what every key the app reads is for", () => {
    expect(Object.keys(PROPERTY_USES).sort()).toEqual(DEFAULT_PROPERTY_KEYS.map((k) => k.key).sort());
  });

  it("names only tools that exist", () => {
    const names = new Set(MCP_TOOLS.map((t) => t.name));
    expect(GUIDE_TOOLS.flatMap((t) => t.tools).filter((t) => !names.has(t))).toEqual([]);
  });
});

describe("workspaceGuide", () => {
  it("lists the workspace's own properties and choices beside the app's", () => {
    const text = guide({
      propertyKeys: [
        { key: "status", kind: "choice", choices: ["draft", "done"] },
        { key: "rating", kind: "text" },
      ],
    });
    expect(text).toContain("| `status` | one of: draft, done |");
    expect(text).toContain("| `rating` | one line of text | Added by this workspace. |");
    // Not in the workspace's list, but the app reads it all the same.
    expect(text).toContain("| `aliases` |");
  });

  it("leaves out notation that is switched off or needs beta", () => {
    expect(guide()).toContain("```mermaid");
    expect(guide()).not.toContain("```dataview");
    expect(guide({ betaFeatures: true })).toContain("```dataview");
    expect(guide({ disabledMarkdownFeatures: ["mermaid"] })).not.toContain("```mermaid");
    expect(guide({ htmlBlocks: "text" })).not.toContain("```html");
  });

  it("writes notation the way a note would, without table escapes", () => {
    expect(guide()).toContain("`[[Note|label]]`");
  });

  it("keeps a value from a note inside its table cell", () => {
    const text = guide(
      {},
      { types: [{ name: "a | b\n# c", count: 1, columns: [], statuses: [], folder: "", template: null }] },
    );
    expect(text).toContain("| a \\| b # c | 1 | — | — | (root) | — |");
  });

  it("says when notes were left unread", () => {
    expect(guide()).not.toContain("were not read");
    expect(guide({}, { unread: 12 })).toContain("12 notes were not read");
  });
});
