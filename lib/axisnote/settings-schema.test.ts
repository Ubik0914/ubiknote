import { describe, expect, it } from "vitest";

import { parseSettings } from "@/lib/axisnote/config";
import {
  AUTOSAVE_DELAY_MS_MAX,
  AUTOSAVE_DELAY_MS_MIN,
  DEFAULT_SETTINGS,
  NOTE_FONT_CLASS_VALUES,
  NOTE_FONT_SIZE_MAX,
  NOTE_FONT_SIZE_MIN,
  NOTE_WIDTH_MAX,
  NOTE_WIDTH_MIN,
  SETTINGS_SCHEMA,
  SETTING_KEYS,
  VALID_NOTE_FONTS,
  parseSettingsObject,
} from "@/lib/axisnote/settings-schema";

// The point of the registry is that a setting is described once (#469). These
// check that nothing can quietly get out of step with it — the derived type and
// defaults, the clamp ranges the dialog reuses, and the font list the CSS class
// swapper walks.

describe("the registry is the single source of truth", () => {
  it("derives DEFAULT_SETTINGS from the schema", () => {
    for (const key of SETTING_KEYS) {
      expect(DEFAULT_SETTINGS[key]).toEqual(SETTINGS_SCHEMA[key].default);
    }
  });

  it("has a default and a parser for every key", () => {
    expect(SETTING_KEYS.length).toBeGreaterThan(0);
    for (const key of SETTING_KEYS) {
      const def = SETTINGS_SCHEMA[key];
      expect(def.default).toBeDefined();
      expect(typeof def.parse).toBe("function");
    }
  });

  it("produces every key from an empty document, and no others", () => {
    expect(Object.keys(parseSettingsObject({})).sort()).toEqual([...SETTING_KEYS].sort());
  });

  it("derives the font CSS classes from the font values, minus the default", () => {
    expect([...NOTE_FONT_CLASS_VALUES].sort()).toEqual(
      VALID_NOTE_FONTS.filter((f) => f !== "system").sort(),
    );
    expect(NOTE_FONT_CLASS_VALUES).not.toContain("system");
  });
});

describe("parseSettingsObject", () => {
  it("fills in every missing key with its default", () => {
    expect(parseSettingsObject({})).toEqual(DEFAULT_SETTINGS);
  });

  it("drops keys the schema doesn't know", () => {
    const parsed = parseSettingsObject({ nonsense: true, betaFeatures: true });
    expect(parsed).not.toHaveProperty("nonsense");
    expect(parsed.betaFeatures).toBe(true);
  });

  it("falls back rather than throwing on a wrong-typed value", () => {
    expect(parseSettingsObject({ betaFeatures: "yes" }).betaFeatures).toBe(false);
    expect(parseSettingsObject({ searchSort: 42 }).searchSort).toBe(
      DEFAULT_SETTINGS.searchSort,
    );
    expect(parseSettingsObject({ noteFontSize: "big" }).noteFontSize).toBe(
      DEFAULT_SETTINGS.noteFontSize,
    );
  });

  it("keeps a valid value of every kind", () => {
    const parsed = parseSettingsObject({
      betaFeatures: true,
      searchSort: "recent",
      language: "ja",
      folderIcon: "chevron",
      untitledName: "date",
      noteFont: "serif",
      noteFontSize: 18,
      noteWidth: 70,
      autosaveDelayMs: 3000,
    });
    expect(parsed).toMatchObject({
      betaFeatures: true,
      searchSort: "recent",
      language: "ja",
      folderIcon: "chevron",
      untitledName: "date",
      noteFont: "serif",
      noteFontSize: 18,
      noteWidth: 70,
      autosaveDelayMs: 3000,
    });
  });

  describe("clamping", () => {
    it("pins a numeric setting inside its range", () => {
      expect(parseSettingsObject({ noteFontSize: 999 }).noteFontSize).toBe(
        NOTE_FONT_SIZE_MAX,
      );
      expect(parseSettingsObject({ noteFontSize: 1 }).noteFontSize).toBe(
        NOTE_FONT_SIZE_MIN,
      );
      expect(parseSettingsObject({ noteWidth: 0 }).noteWidth).toBe(NOTE_WIDTH_MIN);
      expect(parseSettingsObject({ noteWidth: 1000 }).noteWidth).toBe(NOTE_WIDTH_MAX);
      expect(parseSettingsObject({ autosaveDelayMs: 1 }).autosaveDelayMs).toBe(
        AUTOSAVE_DELAY_MS_MIN,
      );
      expect(parseSettingsObject({ autosaveDelayMs: 10 ** 9 }).autosaveDelayMs).toBe(
        AUTOSAVE_DELAY_MS_MAX,
      );
    });

    it("rounds a fractional value", () => {
      expect(parseSettingsObject({ noteFontSize: 16.6 }).noteFontSize).toBe(17);
    });

    it("rejects a non-finite number", () => {
      expect(parseSettingsObject({ noteWidth: Number.NaN }).noteWidth).toBe(
        DEFAULT_SETTINGS.noteWidth,
      );
      expect(parseSettingsObject({ noteWidth: Infinity }).noteWidth).toBe(
        DEFAULT_SETTINGS.noteWidth,
      );
    });
  });

  describe("folders", () => {
    it("keeps an empty note folder, which means 'the folder you're in'", () => {
      expect(parseSettingsObject({ noteFolder: "" }).noteFolder).toBe("");
    });

    it("never lets the archive folder end up empty", () => {
      expect(parseSettingsObject({ archiveFolder: "" }).archiveFolder).toBe(
        DEFAULT_SETTINGS.archiveFolder,
      );
    });
  });
});

describe("parseSettings", () => {
  it("is parseSettingsObject over the file's text", () => {
    expect(parseSettings(JSON.stringify({ noteFont: "mono" }))).toEqual(
      parseSettingsObject({ noteFont: "mono" }),
    );
  });

  it("falls back to the defaults for a malformed or non-object document", () => {
    expect(parseSettings("not json at all")).toEqual(DEFAULT_SETTINGS);
    expect(parseSettings("[]")).toEqual(DEFAULT_SETTINGS);
    expect(parseSettings("")).toEqual(DEFAULT_SETTINGS);
  });
});
