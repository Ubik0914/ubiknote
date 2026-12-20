import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import { afterEach, describe, expect, it } from "vitest";

import { RENAMED_THEMES } from "@/lib/axisnote/workspace-config";
import {
  AUTOSAVE_DELAY_MS_MAX,
  AUTOSAVE_DELAY_MS_MIN,
  DEFAULT_SETTINGS,
  NOTE_FONT_SIZE_MAX,
  NOTE_FONT_SIZE_MIN,
  NOTE_WIDTH_MAX,
  NOTE_WIDTH_MIN,
  DEFAULT_BACKGROUND,
  loadAppearance,
  loadThemeBackground,
  loadThemes,
  parseSettings,
  resolveDefaultThemeSlug,
} from "@/lib/axisnote/config";

describe("parseSettings — noteFont", () => {
  it("defaults to system when the file is missing or empty", () => {
    expect(parseSettings("").noteFont).toBe("system");
    expect(parseSettings("not json").noteFont).toBe(DEFAULT_SETTINGS.noteFont);
  });

  it("accepts each valid font value", () => {
    for (const font of [
      "system",
      "serif",
      "mono",
      "rounded",
      "classic",
      "slab",
      "condensed",
      "handwriting",
      "elegant",
      "typewriter",
      "hack",
    ]) {
      expect(parseSettings(JSON.stringify({ noteFont: font })).noteFont).toBe(font);
    }
  });

  it("falls back to the default for an unknown or malformed value", () => {
    expect(parseSettings(JSON.stringify({ noteFont: "comic-sans" })).noteFont).toBe(
      "system",
    );
    expect(parseSettings(JSON.stringify({ noteFont: 42 })).noteFont).toBe("system");
    expect(parseSettings(JSON.stringify({})).noteFont).toBe("system");
  });

  it("parses noteFont independently of the other settings keys", () => {
    const parsed = parseSettings(
      JSON.stringify({ betaFeatures: true, noteFont: "serif" }),
    );
    expect(parsed.betaFeatures).toBe(true);
    expect(parsed.noteFont).toBe("serif");
  });
});

describe("parseSettings — publicReadonly", () => {
  it("defaults to false when missing or non-boolean", () => {
    expect(parseSettings("").publicReadonly).toBe(false);
    expect(parseSettings(JSON.stringify({})).publicReadonly).toBe(
      DEFAULT_SETTINGS.publicReadonly,
    );
    expect(parseSettings(JSON.stringify({ publicReadonly: "yes" })).publicReadonly).toBe(
      false,
    );
  });

  it("reads an explicit boolean", () => {
    expect(parseSettings(JSON.stringify({ publicReadonly: true })).publicReadonly).toBe(
      true,
    );
    expect(parseSettings(JSON.stringify({ publicReadonly: false })).publicReadonly).toBe(
      false,
    );
  });
});

describe("parseSettings — interfaceFont / codeFont", () => {
  it("default to system", () => {
    const parsed = parseSettings("");
    expect(parsed.interfaceFont).toBe("system");
    expect(parsed.codeFont).toBe("system");
  });

  it("accept a valid value, independently of each other and of noteFont", () => {
    const parsed = parseSettings(
      JSON.stringify({
        noteFont: "serif",
        interfaceFont: "rounded",
        codeFont: "typewriter",
      }),
    );
    expect(parsed.noteFont).toBe("serif");
    expect(parsed.interfaceFont).toBe("rounded");
    expect(parsed.codeFont).toBe("typewriter");
  });

  it("fall back to the default for an unknown or malformed value", () => {
    const parsed = parseSettings(
      JSON.stringify({ interfaceFont: "comic-sans", codeFont: 42 }),
    );
    expect(parsed.interfaceFont).toBe("system");
    expect(parsed.codeFont).toBe("system");
  });
});

describe("parseSettings — noteFontSize", () => {
  it("defaults to 16 when missing or malformed", () => {
    expect(parseSettings("").noteFontSize).toBe(16);
    expect(parseSettings(JSON.stringify({ noteFontSize: "big" })).noteFontSize).toBe(16);
    expect(parseSettings(JSON.stringify({ noteFontSize: null })).noteFontSize).toBe(16);
  });

  it("accepts a value within range", () => {
    expect(parseSettings(JSON.stringify({ noteFontSize: 18 })).noteFontSize).toBe(18);
  });

  it("clamps a value outside [MIN, MAX] instead of rejecting it outright", () => {
    expect(
      parseSettings(JSON.stringify({ noteFontSize: NOTE_FONT_SIZE_MIN - 10 }))
        .noteFontSize,
    ).toBe(NOTE_FONT_SIZE_MIN);
    expect(
      parseSettings(JSON.stringify({ noteFontSize: NOTE_FONT_SIZE_MAX + 10 }))
        .noteFontSize,
    ).toBe(NOTE_FONT_SIZE_MAX);
  });

  it("rounds a fractional value", () => {
    expect(parseSettings(JSON.stringify({ noteFontSize: 17.6 })).noteFontSize).toBe(18);
  });
});

describe("parseSettings — noteWidth", () => {
  it("defaults to 100 when missing or malformed", () => {
    expect(parseSettings("").noteWidth).toBe(100);
    expect(parseSettings(JSON.stringify({ noteWidth: "big" })).noteWidth).toBe(100);
    expect(parseSettings(JSON.stringify({ noteWidth: null })).noteWidth).toBe(100);
  });

  it("accepts a value within range", () => {
    expect(parseSettings(JSON.stringify({ noteWidth: 70 })).noteWidth).toBe(70);
  });

  it("clamps a value outside [MIN, MAX] instead of rejecting it outright", () => {
    expect(
      parseSettings(JSON.stringify({ noteWidth: NOTE_WIDTH_MIN - 10 })).noteWidth,
    ).toBe(NOTE_WIDTH_MIN);
    expect(
      parseSettings(JSON.stringify({ noteWidth: NOTE_WIDTH_MAX + 10 })).noteWidth,
    ).toBe(NOTE_WIDTH_MAX);
  });

  it("rounds a fractional value", () => {
    expect(parseSettings(JSON.stringify({ noteWidth: 74.6 })).noteWidth).toBe(75);
  });
});

describe("parseSettings — autosaveDelayMs", () => {
  it("defaults to 5000ms when missing or malformed", () => {
    expect(parseSettings("").autosaveDelayMs).toBe(5000);
    expect(
      parseSettings(JSON.stringify({ autosaveDelayMs: "fast" })).autosaveDelayMs,
    ).toBe(DEFAULT_SETTINGS.autosaveDelayMs);
    expect(
      parseSettings(JSON.stringify({ autosaveDelayMs: null })).autosaveDelayMs,
    ).toBe(DEFAULT_SETTINGS.autosaveDelayMs);
  });

  it("accepts a value within range", () => {
    expect(
      parseSettings(JSON.stringify({ autosaveDelayMs: 10_000 })).autosaveDelayMs,
    ).toBe(10_000);
  });

  it("clamps a value outside [MIN, MAX] instead of rejecting it outright", () => {
    expect(
      parseSettings(JSON.stringify({ autosaveDelayMs: AUTOSAVE_DELAY_MS_MIN - 500 }))
        .autosaveDelayMs,
    ).toBe(AUTOSAVE_DELAY_MS_MIN);
    expect(
      parseSettings(JSON.stringify({ autosaveDelayMs: AUTOSAVE_DELAY_MS_MAX + 5000 }))
        .autosaveDelayMs,
    ).toBe(AUTOSAVE_DELAY_MS_MAX);
  });

  it("rounds a fractional value", () => {
    expect(
      parseSettings(JSON.stringify({ autosaveDelayMs: 4500.6 })).autosaveDelayMs,
    ).toBe(4501);
  });
});

// The web app manifest bakes one colour in at install time and cannot change
// it afterwards, so it has to be the colour the app really opens into — read
// out of the theme that is actually on.
describe("resolveDefaultThemeSlug", () => {
  const themes = [
    { slug: "andromeda", dir: "Andromeda", label: "Andromeda" },
    { slug: "tomorrow", dir: "Tomorrow", label: "Tomorrow" },
  ] as Parameters<typeof resolveDefaultThemeSlug>[1];
  const pick = (cssTheme: string) =>
    resolveDefaultThemeSlug({ cssTheme, baseColorScheme: "dark" }, themes);

  it("keeps the built-in look when that is what is asked for", () => {
    expect(pick("default")).toBe("default");
    expect(pick("Default")).toBe("default");
  });

  it("still finds an installed theme by name", () => {
    expect(pick("Tomorrow")).toBe("tomorrow");
  });

  it("falls back to the first theme for a name it does not know", () => {
    expect(pick("nope")).toBe("andromeda");
  });
});

describe("the shipped default appearance", () => {
  it("is the built-in grey on black", async () => {
    const appearance = await loadAppearance();
    expect(appearance.cssTheme).toBe("default");
    expect(appearance.baseColorScheme).toBe("dark");
  });
});

describe("renamed themes", () => {
  it("point at themes that ship, and no old name is still a theme of its own", async () => {
    const shipped = new Set((await loadThemes()).map((t) => t.slug));
    for (const [from, to] of Object.entries(RENAMED_THEMES)) {
      expect(shipped.has(to), `${from} → ${to}`).toBe(true);
      expect(shipped.has(from), from).toBe(false);
    }
  });
});

describe("loadThemeBackground", () => {
  it("reads both sides of a bundled theme", async () => {
    const tomorrow = await loadThemeBackground("Tomorrow");
    expect(tomorrow).toEqual({ light: "#ffffff", dark: "#1d1f21" });
    // A theme whose light side is nothing like the built-in white, so a
    // regression that quietly fell back would show.
    const kanagawa = await loadThemeBackground("Kanagawa");
    expect(kanagawa).toEqual({ light: "#f2ecbc", dark: "#1f1f28" });
  });

  it("falls back to the built-in values for a theme it cannot read", async () => {
    expect(await loadThemeBackground("NoSuchTheme")).toEqual({
      ...DEFAULT_BACKGROUND,
    });
  });
});

describe("parseSettings — autosave off", () => {
  it("keeps 0 rather than clamping it up to the minimum", () => {
    expect(parseSettings(JSON.stringify({ autosaveDelayMs: 0 })).autosaveDelayMs).toBe(0);
  });

  it("treats a negative as off too", () => {
    expect(parseSettings(JSON.stringify({ autosaveDelayMs: -1 })).autosaveDelayMs).toBe(0);
  });

  it("still clamps a real interval into the usable range", () => {
    expect(
      parseSettings(JSON.stringify({ autosaveDelayMs: 200 })).autosaveDelayMs,
    ).toBe(AUTOSAVE_DELAY_MS_MIN);
    expect(
      parseSettings(JSON.stringify({ autosaveDelayMs: 90_000 })).autosaveDelayMs,
    ).toBe(AUTOSAVE_DELAY_MS_MAX);
  });
});

describe("the app's own config directory", () => {
  // `.websidian/` until this app was renamed, `.axisnote/` now. A deployment
  // that still has the old one has to keep its themes and its chosen
  // appearance rather than quietly dropping to the built-in defaults — which
  // is a failure that looks like nothing at all, since the app still works.
  //
  // Driven through `process.cwd()`, which is what the loaders resolve
  // against, in a temporary directory so nothing here touches the repository.
  const cwd = process.cwd();
  let dir = "";

  afterEach(() => {
    process.chdir(cwd);
    if (dir) rmSync(dir, { recursive: true, force: true });
    dir = "";
  });

  /** A tree whose app config lives in `name`, with a theme nothing else has. */
  function tree(name: string) {
    dir = mkdtempSync(path.join(tmpdir(), "axisnote-config-"));
    mkdirSync(path.join(dir, name), { recursive: true });
    writeFileSync(
      path.join(dir, name, "appearance.json"),
      JSON.stringify({ cssTheme: "nord", baseColorScheme: "light" }),
    );
    process.chdir(dir);
  }

  it("reads the current name", async () => {
    tree(".axisnote");
    expect((await loadAppearance()).cssTheme).toBe("nord");
  });

  it("falls back to the name it had before the rename", async () => {
    tree(".websidian");
    expect((await loadAppearance()).cssTheme).toBe("nord");
  });

  it("prefers the current name when a tree has both", async () => {
    tree(".axisnote");
    mkdirSync(path.join(dir, ".websidian"), { recursive: true });
    writeFileSync(
      path.join(dir, ".websidian", "appearance.json"),
      JSON.stringify({ cssTheme: "dracula", baseColorScheme: "dark" }),
    );
    expect((await loadAppearance()).cssTheme).toBe("nord");
  });

  it("uses the built-in default when a tree has neither", async () => {
    dir = mkdtempSync(path.join(tmpdir(), "axisnote-config-"));
    process.chdir(dir);
    expect((await loadAppearance()).cssTheme).not.toBe("nord");
  });
});
