import { describe, expect, it } from "vitest";

import { resolveThemeSlug } from "@/lib/axisnote/workspace-config";
import {
  DEFAULT_PALETTE,
  contrastRatio,
  customThemeSlug,
  customThemesFromPaths,
  generateManifest,
  generateThemeCss,
  mix,
  normalizeHex,
  paletteForEditing,
  parseManifestPalette,
  parseThemeCss,
  themeStylesheet,
  themeVariables,
  validThemeName,
} from "@/lib/workspace/custom-theme";

describe("colours", () => {
  it("normalises hex and refuses anything else", () => {
    expect(normalizeHex("#ABC")).toBe("#aabbcc");
    expect(normalizeHex(" #112233 ")).toBe("#112233");
    expect(normalizeHex("red")).toBeNull();
    expect(normalizeHex("url(x)")).toBeNull();
    expect(normalizeHex("#12345")).toBeNull();
  });

  it("mixes and measures", () => {
    expect(mix("#ffffff", "#000000", 0.5)).toBe("#808080");
    expect(contrastRatio("#000000", "#ffffff")).toBeCloseTo(21, 0);
  });
});

describe("themeVariables", () => {
  it("sets the same names in both variants, all hex", () => {
    const light = themeVariables(DEFAULT_PALETTE.light, "light");
    const dark = themeVariables(DEFAULT_PALETTE.dark, "dark");
    expect(Object.keys(light).sort()).toEqual(Object.keys(dark).sort());
    for (const value of [...Object.values(light), ...Object.values(dark)]) {
      expect(value).toMatch(/^#[0-9a-f]{6}$/);
    }
    expect(light["--background"]).toBe("#ffffff");
    expect(dark["--color-zinc-900"]).toBe(DEFAULT_PALETTE.dark.background);
  });
});

describe("names", () => {
  it("takes plain names only", () => {
    expect(validThemeName("  Ocean   Blue ")).toBe("Ocean Blue");
    expect(validThemeName("../etc")).toBeNull();
    expect(validThemeName("a/b")).toBeNull();
    expect(validThemeName("")).toBeNull();
    expect(validThemeName("x".repeat(41))).toBeNull();
  });

  it("slugs a name under the custom prefix", () => {
    expect(customThemeSlug("Ocean Blue")).toBe("custom-ocean-blue");
  });

  it("finds themes in the tree, one level deep", () => {
    const refs = customThemesFromPaths([
      ".workspace-md/themes/Ocean/theme.css",
      ".workspace-md/themes/Ocean/manifest.json",
      ".workspace-md/themes/Deep/nested/theme.css",
      "notes/theme.css",
    ]);
    expect(refs).toEqual([{ dir: "Ocean", slug: "custom-ocean", label: "Ocean" }]);
  });
});

describe("files", () => {
  const palette = {
    light: { ...DEFAULT_PALETTE.light, primary: "#123456" },
    dark: { ...DEFAULT_PALETTE.dark, link: "#abcdef" },
  };

  it("reads back what it writes", () => {
    const css = generateThemeCss("Ocean", palette);
    const vars = parseThemeCss(css, "custom-ocean");
    expect(vars.light).toEqual(themeVariables(palette.light, "light"));
    expect(vars.dark).toEqual(themeVariables(palette.dark, "dark"));
    expect(parseManifestPalette(generateManifest("Ocean", palette))).toEqual(palette);
  });

  it("applies colours and nothing else, whatever the file holds", () => {
    const css = `
      @import url("https://evil.example/x.css");
      html.theme-custom-ocean {
        --background: #101010;
        --foreground: url(https://evil.example/leak);
        --color-zinc-500: red;
        --not-a-theme-var: #ffffff;
        color: #ff0000;
      }
      html.theme-custom-ocean.dark { --background: #000; }
      body { --background: #222222; }
      html.theme-custom-other { --background: #333333; }
    `;
    const vars = parseThemeCss(css, "custom-ocean");
    expect(vars.light).toEqual({ "--background": "#101010" });
    expect(vars.dark).toEqual({ "--background": "#000000" });
    const sheet = themeStylesheet("custom-ocean", vars);
    expect(sheet).not.toMatch(/url|import|evil|color:/);
    expect(sheet).toContain("html.theme-custom-ocean {");
  });

  // #473: a theme written by hand may set the interface's colour roles.
  it("reads the colour roles a theme sets by hand", () => {
    const css = `
      html.theme-custom-ocean { --wsd-ink-muted: #556677; --wsd-made-up: #123456; }
      html.theme-custom-ocean.dark { --wsd-line: #223344; }
    `;
    const vars = parseThemeCss(css, "custom-ocean");
    expect(vars.light).toEqual({ "--wsd-ink-muted": "#556677" });
    expect(vars.dark).toEqual({ "--wsd-line": "#223344" });
  });

  it("refuses to build a stylesheet for a slug that is not a custom one", () => {
    expect(themeStylesheet("x } body { color: red", { light: { "--background": "#000000" }, dark: {} })).toBe("");
  });

  it("edits from the manifest, or else from the variables", () => {
    const vars = parseThemeCss(generateThemeCss("Ocean", palette), "custom-ocean");
    expect(paletteForEditing(generateManifest("Ocean", palette), vars)).toEqual(palette);
    const fromVars = paletteForEditing(null, vars);
    expect(fromVars.light.background).toBe(palette.light.background);
    expect(fromVars.light.primary).toBe("#123456");
    expect(paletteForEditing("{not json", { light: {}, dark: {} })).toEqual(DEFAULT_PALETTE);
  });
});

describe("resolveThemeSlug", () => {
  it("keeps a custom theme rather than falling back to a bundled one", () => {
    expect(resolveThemeSlug("custom-ocean", [{ slug: "nord", label: "Nord" }])).toBe("custom-ocean");
  });
});
