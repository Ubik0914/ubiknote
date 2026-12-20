import { describe, expect, it } from "vitest";

import { timestampName, untitledNoteName } from "@/lib/workspace/untitled-name";

const AT = new Date(2026, 5, 29, 15, 30, 45); // 2026-06-29 15:30:45 local

describe("timestampName", () => {
  it("is sortable, zero-padded, and carries the time", () => {
    expect(timestampName(AT)).toBe("2026-06-29-153045");
    expect(timestampName(new Date(2026, 0, 2, 3, 4, 5))).toBe("2026-01-02-030405");
  });

  it("distinguishes two notes made the same day", () => {
    // The whole reason the time is in there: a date alone would name both the
    // same, and saving the second would overwrite the first.
    const a = timestampName(new Date(2026, 5, 29, 9, 0, 0));
    const b = timestampName(new Date(2026, 5, 29, 17, 0, 0));
    expect(a).not.toBe(b);
  });
});

describe("untitledNoteName", () => {
  it("takes the first line when that is the chosen source", () => {
    expect(untitledNoteName("first-line", "Buy milk\nand eggs", AT)).toBe("Buy milk");
    expect(untitledNoteName("first-line", "# Project plan\n\nbody", AT)).toBe(
      "Project plan",
    );
  });

  it("takes the clock when that is the chosen source, whatever the body says", () => {
    expect(untitledNoteName("date", "Buy milk", AT)).toBe("2026-06-29-153045");
    expect(untitledNoteName("date", "", AT)).toBe("2026-06-29-153045");
  });

  it("comes back empty only for a first line that isn't there", () => {
    // The caller reads this as "ask the user" — and the date source, which
    // always answers, can never land there.
    expect(untitledNoteName("first-line", "", AT)).toBe("");
    expect(untitledNoteName("first-line", "   \n\n  ", AT)).toBe("");
    expect(untitledNoteName("date", "   \n\n  ", AT)).not.toBe("");
  });
});
