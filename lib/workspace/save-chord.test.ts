import { describe, expect, it } from "vitest";

import { saveChord } from "@/lib/workspace/save-chord";

const press = (key: string, mods: Partial<Record<"metaKey" | "ctrlKey" | "altKey", boolean>> = {}) => ({
  key,
  metaKey: false,
  ctrlKey: false,
  altKey: false,
  ...mods,
});

describe("saveChord", () => {
  it("takes either modifier, on either platform", () => {
    expect(saveChord(press("s", { metaKey: true }))).toBe("s");
    expect(saveChord(press("s", { ctrlKey: true }))).toBe("s");
    expect(saveChord(press("Enter", { metaKey: true }))).toBe("enter");
    expect(saveChord(press("Enter", { ctrlKey: true }))).toBe("enter");
  });

  it("knows a capital S, which is what Shift sends", () => {
    expect(saveChord(press("S", { metaKey: true }))).toBe("s");
  });

  it("is nothing without a modifier", () => {
    expect(saveChord(press("s"))).toBeNull();
    // A bare Enter is a newline in the editor and arms the rename in the title.
    expect(saveChord(press("Enter"))).toBeNull();
  });

  it("is nothing with Alt held", () => {
    expect(saveChord(press("s", { metaKey: true, altKey: true }))).toBeNull();
    expect(saveChord(press("Enter", { ctrlKey: true, altKey: true }))).toBeNull();
  });

  it("is nothing for any other key", () => {
    expect(saveChord(press("a", { metaKey: true }))).toBeNull();
    expect(saveChord(press("Escape", { metaKey: true }))).toBeNull();
    expect(saveChord(press("", { metaKey: true }))).toBeNull();
  });
});
