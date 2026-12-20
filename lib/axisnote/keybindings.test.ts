import { describe, expect, it } from "vitest";

import {
  chordFromEvent,
  chordIsBare,
  DEFAULT_KEYBINDINGS,
  eventMatchesChord,
  formatChordLabel,
  parseChord,
  parseKeybindings,
  serializeChord,
  type ChordEvent,
} from "./keybindings";

function event(overrides: Partial<ChordEvent>): ChordEvent {
  return {
    key: "",
    code: "",
    metaKey: false,
    ctrlKey: false,
    altKey: false,
    shiftKey: false,
    ...overrides,
  };
}

describe("parseChord", () => {
  it("parses modifiers and normalizes the key", () => {
    expect(parseChord("mod+alt+arrowleft")).toEqual({
      key: "ArrowLeft",
      mod: true,
      ctrl: false,
      alt: true,
      shift: false,
    });
    expect(parseChord("Cmd+Shift+m")?.key).toBe("M");
    expect(parseChord("Opt+Left")?.key).toBe("ArrowLeft");
  });

  it("accepts bare symbol keys", () => {
    expect(parseChord("?")).toEqual({ key: "?", mod: false, ctrl: false, alt: false, shift: false });
  });

  it("rejects chords without a key, with unknown names, or with two keys", () => {
    expect(parseChord("Mod+Shift")).toBeNull();
    expect(parseChord("Mod+Frobnicate")).toBeNull();
    expect(parseChord("Mod+A+B")).toBeNull();
    expect(parseChord("")).toBeNull();
  });

  it("round-trips through serializeChord", () => {
    for (const chords of Object.values(DEFAULT_KEYBINDINGS)) {
      for (const raw of chords) {
        const chord = parseChord(raw);
        expect(chord).not.toBeNull();
        expect(serializeChord(chord!)).toBe(raw);
      }
    }
  });
});

describe("eventMatchesChord", () => {
  it("matches Mod against either meta or ctrl", () => {
    const chord = parseChord("Mod+K")!;
    expect(eventMatchesChord(event({ key: "k", code: "KeyK", metaKey: true }), chord)).toBe(true);
    expect(eventMatchesChord(event({ key: "k", code: "KeyK", ctrlKey: true }), chord)).toBe(true);
    expect(eventMatchesChord(event({ key: "k", code: "KeyK" }), chord)).toBe(false);
  });

  it("matches Alt-combos by code on macOS (Alt+W produces ∑)", () => {
    const chord = parseChord("Mod+Alt+W")!;
    expect(
      eventMatchesChord(
        event({ key: "∑", code: "KeyW", metaKey: true, altKey: true }),
        chord,
      ),
    ).toBe(true);
  });

  it("requires exact Alt/Shift state", () => {
    const chord = parseChord("Mod+Alt+ArrowLeft")!;
    expect(
      eventMatchesChord(event({ key: "ArrowLeft", metaKey: true, altKey: true }), chord),
    ).toBe(true);
    expect(eventMatchesChord(event({ key: "ArrowLeft", metaKey: true }), chord)).toBe(false);
    expect(
      eventMatchesChord(
        event({ key: "ArrowLeft", metaKey: true, altKey: true, shiftKey: true }),
        chord,
      ),
    ).toBe(false);
  });

  it("matches explicit Shift+symbol chords by physical key", () => {
    // ⌘⇧, produces key "<" on US layouts; the chord still matches via code.
    const shifted = parseChord("Mod+Shift+,")!;
    expect(
      eventMatchesChord(event({ key: "<", code: "Comma", metaKey: true, shiftKey: true }), shifted),
    ).toBe(true);
    expect(
      eventMatchesChord(event({ key: ",", code: "Comma", metaKey: true }), shifted),
    ).toBe(false);

    // The unshifted chord matches ⌘, and not the shifted press.
    const plain = parseChord("Mod+,")!;
    expect(eventMatchesChord(event({ key: ",", code: "Comma", metaKey: true }), plain)).toBe(true);
    expect(
      eventMatchesChord(event({ key: "<", code: "Comma", metaKey: true, shiftKey: true }), plain),
    ).toBe(false);
  });

  it("rejects stray primary modifiers on bare chords, ignores Shift on symbols", () => {
    const chord = parseChord("?")!;
    expect(eventMatchesChord(event({ key: "?", shiftKey: true }), chord)).toBe(true);
    expect(eventMatchesChord(event({ key: "?", metaKey: true }), chord)).toBe(false);
    expect(chordIsBare(chord)).toBe(true);
    expect(chordIsBare(parseChord("Mod+Alt+T")!)).toBe(false);
  });
});

describe("chordFromEvent", () => {
  it("captures letters by physical key and maps the platform modifier", () => {
    const mac = chordFromEvent(event({ key: "†", code: "KeyT", metaKey: true, altKey: true }), true);
    expect(mac).toEqual({ key: "T", mod: true, ctrl: false, alt: true, shift: false });
    const win = chordFromEvent(event({ key: "t", code: "KeyT", ctrlKey: true }), false);
    expect(win?.mod).toBe(true);
  });

  it("returns null for pure modifier presses", () => {
    expect(chordFromEvent(event({ key: "Meta", code: "MetaLeft", metaKey: true }), true)).toBeNull();
    expect(chordFromEvent(event({ key: "Shift", code: "ShiftLeft", shiftKey: true }), true)).toBeNull();
  });
});

describe("formatChordLabel", () => {
  it("uses mac symbols on macOS and Ctrl+ prose elsewhere", () => {
    expect(formatChordLabel("Mod+Alt+ArrowLeft", true)).toBe("⌥⌘←");
    expect(formatChordLabel("Mod+Alt+ArrowLeft", false)).toBe("Ctrl+Alt+Left");
    expect(formatChordLabel("Mod+Shift+M", true)).toBe("⇧⌘M");
  });
});

describe("parseKeybindings", () => {
  it("falls back to defaults for missing or malformed documents", () => {
    expect(parseKeybindings("not json")).toEqual(DEFAULT_KEYBINDINGS);
    expect(parseKeybindings("[1,2]")).toEqual(DEFAULT_KEYBINDINGS);
  });

  it("merges overrides, accepts single strings, and allows disabling", () => {
    const parsed = parseKeybindings(
      JSON.stringify({
        search: "Mod+P",
        "toggle-sidebar": [],
        "search-in-vault": ["Mod+Alt+F", "garbage+++", 42],
        unknown: ["Mod+Z"],
      }),
    );
    expect(parsed.search).toEqual(["Mod+P"]);
    expect(parsed["toggle-sidebar"]).toEqual([]);
    expect(parsed["search-in-vault"]).toEqual(["Mod+Alt+F"]);
    expect(parsed["new-note"]).toEqual(DEFAULT_KEYBINDINGS["new-note"]);
    expect("unknown" in parsed).toBe(false);
  });

  it("honors a caller-supplied default map", () => {
    const base = { ...DEFAULT_KEYBINDINGS, search: ["Mod+P"] };
    expect(parseKeybindings("{}", base).search).toEqual(["Mod+P"]);
  });
});

describe("the switch-profile binding", () => {
  it("is bound to ⌘⇧M and is rebindable like the rest", () => {
    // ⌘M is macOS's minimise and a browser menu elsewhere, so the shifted
    // chord is the one that can actually be caught.
    expect(DEFAULT_KEYBINDINGS["switch-profile"]).toEqual(["Mod+Shift+M"]);
    const chord = parseChord("Mod+Shift+M");
    expect(chord).not.toBeNull();
    expect(
      eventMatchesChord(
        { key: "M", code: "KeyM", metaKey: true, ctrlKey: false, altKey: false, shiftKey: true },
        chord!,
      ),
    ).toBe(true);
    // Not ⌘M, which belongs to the window.
    expect(
      eventMatchesChord(
        { key: "m", code: "KeyM", metaKey: true, ctrlKey: false, altKey: false, shiftKey: false },
        chord!,
      ),
    ).toBe(false);
    expect(parseKeybindings(JSON.stringify({ "switch-profile": [] }))["switch-profile"]).toEqual([]);
  });
});
