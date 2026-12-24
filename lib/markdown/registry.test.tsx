import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { MarkdownView } from "@/components/markdown-view";
import { composeEditor, EDITOR_FEATURES } from "@/lib/markdown/editor-registry";
import { composeMarkdown, fenceFor, MARKDOWN_FEATURES } from "@/lib/markdown/registry";
import { parseSettingsObject } from "@/lib/axisnote/settings-schema";

// #475: what the renderer and the editor understand is a list, and a
// workspace can switch entries off. These pin the folding and, above all,
// that no feature — enabled or disabled — gets anything past the sanitizer.

const html = (content: string, disabledFeatures?: string[]) =>
  renderToStaticMarkup(createElement(MarkdownView, { content, disabledFeatures }));

describe("composeMarkdown", () => {
  it("keeps every feature by default, ids unique", () => {
    const ids = MARKDOWN_FEATURES.map((f) => f.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(composeMarkdown().fences.length).toBeGreaterThan(0);
  });

  it("drops a disabled fence and lets highlighting have it back", () => {
    expect(fenceFor(composeMarkdown().fences, "mermaid")).toBeDefined();
    expect(fenceFor(composeMarkdown(["mermaid"]).fences, "mermaid")).toBeUndefined();
  });

  it("adds a feature's classes to the schema only while it is on", () => {
    const allowed = (disabled: string[]) =>
      JSON.stringify(composeMarkdown(disabled).sanitizeSchema.attributes?.span ?? []);
    expect(allowed([])).toContain("math-inline");
    expect(allowed(["math"])).not.toContain("math-inline");
  });

  it("ignores an id it does not know", () => {
    expect(composeMarkdown(["no-such-feature"]).fences).toEqual(composeMarkdown().fences);
  });
});

describe("MarkdownView with the registry", () => {
  it("draws a mermaid fence as a diagram, and as code once switched off", () => {
    const fence = "```mermaid\ngraph TD; A-->B\n```\n";
    expect(html(fence)).not.toContain('class="language-mermaid"');
    expect(html(fence, ["mermaid"])).toContain("language-mermaid");
  });

  it("draws ```html as a framed page, and as code when html is off", () => {
    const fence = "```html\n<b>hi</b>\n```\n";
    expect(html(fence)).toContain("<iframe");
    const off = html(fence, ["html"]);
    expect(off).not.toContain("<iframe");
    expect(off).toContain("language-html");
  });

  it("leaves the retired ```sandbox as code", () => {
    expect(html("```sandbox\n<b>hi</b>\n```\n")).not.toContain("<iframe");
  });

  it("renders math only while the math feature is on", () => {
    expect(html("$x^2$")).toContain("katex");
    expect(html("$x^2$", ["math"])).not.toContain("katex");
  });

  // The sanitizer is not a feature. Whatever is switched off, raw markup a
  // note carries is still vetted.
  it.each([[[]], [["math", "highlight", "html"]], [MARKDOWN_FEATURES.map((f) => f.id)]])(
    "strips scripts and handlers with %j disabled",
    (disabled) => {
      const out = html('<script>alert(1)</script>\n\n<img src="x" onerror="alert(2)">\n', disabled);
      expect(out).not.toContain("<script");
      expect(out).not.toContain("onerror");
    },
  );
});

describe("composeEditor", () => {
  it("fills each slot in list order", () => {
    const all = composeEditor();
    expect(all.keys.length).toBe(EDITOR_FEATURES.filter((f) => f.keys).length);
    expect(all.paste.length).toBe(2);
  });

  it("leaves a disabled feature out of every slot", () => {
    const off = composeEditor(["tables"]);
    const all = composeEditor();
    expect(off.keys.length).toBe(all.keys.length - 1);
    expect(off.decorations.length).toBe(all.decorations.length - 1);
  });
});

describe("disabledMarkdownFeatures in settings.json", () => {
  it("keeps short names and drops anything else", () => {
    const parsed = parseSettingsObject({
      disabledMarkdownFeatures: ["mermaid", "mermaid", "math", 3, "<script>", "x".repeat(60)],
    });
    expect(parsed.disabledMarkdownFeatures).toEqual(["mermaid", "math"]);
  });

  it("defaults to nothing switched off", () => {
    expect(parseSettingsObject({}).disabledMarkdownFeatures).toEqual([]);
  });
});
