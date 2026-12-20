import { describe, expect, it } from "vitest";

import { isLanguage, resolveLocale, translate } from "@/lib/i18n/locale";
import { MESSAGES } from "@/lib/i18n/messages";

describe("resolveLocale", () => {
  it("takes an explicit choice as-is, whatever the browser says", () => {
    expect(resolveLocale("ja", ["en-US"])).toBe("ja");
    expect(resolveLocale("en", ["ja-JP"])).toBe("en");
  });

  it("follows the browser when set to auto", () => {
    expect(resolveLocale("auto", ["ja-JP", "en-US"])).toBe("ja");
    expect(resolveLocale("auto", ["ja"])).toBe("ja");
    expect(resolveLocale("auto", ["en-GB"])).toBe("en");
  });

  it("skips languages the UI does not speak", () => {
    // First match wins, not first entry: a de/ja browser gets Japanese rather
    // than falling straight through to English.
    expect(resolveLocale("auto", ["de-DE", "ja-JP"])).toBe("ja");
    expect(resolveLocale("auto", ["fr", "de"])).toBe("en");
  });

  it("falls back to English with nothing to go on (the server)", () => {
    expect(resolveLocale("auto", [])).toBe("en");
  });
});

describe("isLanguage", () => {
  it("accepts the three settings values and nothing else", () => {
    expect(isLanguage("auto")).toBe(true);
    expect(isLanguage("en")).toBe(true);
    expect(isLanguage("ja")).toBe(true);
    expect(isLanguage("de")).toBe(false);
    expect(isLanguage("")).toBe(false);
    expect(isLanguage(undefined)).toBe(false);
    expect(isLanguage(2)).toBe(false);
  });
});

describe("translate", () => {
  it("returns the locale's string", () => {
    expect(translate("en", "settings.title")).toBe("Settings");
    expect(translate("ja", "settings.title")).toBe("設定");
  });

  it("falls back to English for an untranslated key", () => {
    // Simulated by reaching for a key ja happens not to define.
    const untranslated = (Object.keys(MESSAGES.en) as (keyof typeof MESSAGES.en)[]).find(
      (k) => !(k in MESSAGES.ja),
    );
    if (untranslated) {
      expect(translate("ja", untranslated)).toBe(MESSAGES.en[untranslated]);
    }
  });

  it("fills placeholders", () => {
    expect(translate("en", "tree.actionsFor", { name: "note.md" })).toBe(
      "Actions for note.md",
    );
    expect(translate("ja", "tree.actionsFor", { name: "note.md" })).toBe(
      "note.md の操作",
    );
  });

  it("leaves a placeholder alone when nothing is passed for it", () => {
    // A missing var should be visible as itself, not as a hole in a sentence.
    expect(translate("en", "tree.actionsFor", {})).toBe("Actions for {name}");
    expect(translate("en", "tree.actionsFor")).toBe("Actions for {name}");
  });
});

describe("the ja dictionary", () => {
  it("has no keys English does not", () => {
    const extra = Object.keys(MESSAGES.ja).filter((k) => !(k in MESSAGES.en));
    expect(extra).toEqual([]);
  });

  it("leaves nothing accidentally untranslated", () => {
    // Not a rule that every key must be translated forever — it is a reminder
    // to translate what this PR claims to cover.
    const missing = Object.keys(MESSAGES.en).filter((k) => !(k in MESSAGES.ja));
    expect(missing).toEqual([]);
  });
});
