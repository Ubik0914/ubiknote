import { describe, expect, it } from "vitest";

import { parseSettingsObject } from "@/lib/axisnote/settings-schema";
import { DEFAULT_PROPERTY_KEYS, isValidPropertyKey, parsePropertyKeys } from "@/lib/markdown/meta-keys";

describe("isValidPropertyKey", () => {
  it("takes a plain key and refuses what YAML would read differently", () => {
    expect(isValidPropertyKey("priority")).toBe(true);
    expect(isValidPropertyKey("期限")).toBe(true);
    for (const bad of ["", " status", "a: b", "#tag", "-x", "line\nbreak", "[x]"]) {
      expect(isValidPropertyKey(bad), bad).toBe(false);
    }
  });
});

describe("parsePropertyKeys", () => {
  it("keeps usable entries and drops the rest, without failing the file", () => {
    const parsed = parsePropertyKeys(
      [
        { key: "priority", kind: "choice", choices: ["high", " low ", "high", ""] },
        { key: "due", kind: "text" },
        { key: "due", kind: "list" }, // repeated
        { key: "bad:key", kind: "text" }, // invalid
        { key: "mood", kind: "choice", choices: [] }, // no choices
        { key: "x", kind: "number" }, // unknown kind
        "nonsense",
        { key: "people", kind: "list" },
      ],
      DEFAULT_PROPERTY_KEYS,
    );
    expect(parsed).toEqual([
      { key: "priority", kind: "choice", choices: ["high", "low"] },
      { key: "due", kind: "text" },
      { key: "people", kind: "list" },
    ]);
  });

  it("falls back when the value is not a list, and keeps an empty list as empty", () => {
    expect(parsePropertyKeys("title", DEFAULT_PROPERTY_KEYS)).toBe(DEFAULT_PROPERTY_KEYS);
    expect(parsePropertyKeys(undefined, DEFAULT_PROPERTY_KEYS)).toBe(DEFAULT_PROPERTY_KEYS);
    expect(parsePropertyKeys([], DEFAULT_PROPERTY_KEYS)).toEqual([]);
  });

  it("is what settings.json is read with, defaulting to the keys the app reads", () => {
    expect(parseSettingsObject({}).propertyKeys.map((k) => k.key)).toEqual([
      "title", "tags", "aliases", "type", "status", "icon", "color",
    ]);
    expect(parseSettingsObject({ propertyKeys: [{ key: "due", kind: "text" }] }).propertyKeys).toEqual([
      { key: "due", kind: "text" },
    ]);
  });
});
