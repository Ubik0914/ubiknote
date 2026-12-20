import { describe, expect, it } from "vitest";

import { parseSettingsObject } from "@/lib/axisnote/settings-schema";
import { FONT_CATALOG, FONT_VALUES, fontCatalogCss } from "@/lib/workspace/font-catalog";
import { previewFontsHref, webFontFamilyParams, webFontsHrefFor } from "@/lib/workspace/web-fonts";

describe("the font catalog", () => {
  it("has unique values usable as class names, and keeps every font the settings offered before", () => {
    expect(new Set(FONT_VALUES).size).toBe(FONT_VALUES.length);
    for (const v of FONT_VALUES) expect(v).toMatch(/^[a-z0-9-]+$/);
    for (const old of ["system", "serif", "mono", "rounded", "classic", "slab", "condensed", "handwriting", "elegant", "typewriter", "hack"]) {
      expect(FONT_VALUES).toContain(old);
    }
  });

  it("writes a stack and the three classes for every font", () => {
    const css = fontCatalogCss();
    for (const f of FONT_CATALOG) {
      expect(css).toContain(`--wsd-stack-${f.value}:`);
      expect(css).toContain(`.wsd-font-${f.value}{--wsd-note-font:var(--wsd-stack-${f.value});}`);
      expect(css).toContain(`.wsd-ui-${f.value}{--wsd-ui-font:var(--wsd-stack-${f.value});}`);
      expect(css).toContain(`.wsd-code-${f.value}{--wsd-code-font:var(--wsd-stack-${f.value});}`);
    }
  });

  it("is what the settings accept, web fonts included", () => {
    const s = parseSettingsObject({ noteFont: "noto-serif-jp", interfaceFont: "inter", codeFont: "nope" });
    expect(s.noteFont).toBe("noto-serif-jp");
    expect(s.interfaceFont).toBe("inter");
    expect(s.codeFont).toBe("system");
  });
});

describe("web fonts", () => {
  it("asks Google Fonts only for the web fonts in use", () => {
    expect(webFontsHrefFor(["system", "serif"])).toBeNull();
    expect(webFontsHrefFor(["noto-sans-jp", "serif", "noto-sans-jp", "jetbrains-mono"])).toBe(
      "https://fonts.googleapis.com/css2?family=Noto+Sans+JP:wght@400;700&family=JetBrains+Mono:wght@400;700&display=swap",
    );
    // Bundled with the app, so nothing to fetch.
    expect(webFontsHrefFor(["zen-old-mincho"])).toBeNull();
    expect(webFontFamilyParams()["yomogi"]).toBe("family=Yomogi");
  });

  it("previews every web font cut down to the characters shown", () => {
    const href = previewFontsHref("ああAa");
    expect(href).toContain("family=Noto+Sans+JP&");
    expect(href).not.toContain("wght@");
    expect(href).toContain(`&text=${encodeURIComponent("あAa")}`);
  });
});
