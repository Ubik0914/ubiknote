import { describe, expect, it } from "vitest";

import {
  betaSettingsVisible,
  canRelock,
  tap,
  TAPS_TO_UNLOCK,
} from "@/lib/workspace/dev-unlock";

/** Tap `n` times from zero, returning every result. */
function tapTimes(n: number, alreadyUnlocked = false) {
  const out = [];
  let count = 0;
  for (let i = 0; i < n; i++) {
    const r = tap(count, alreadyUnlocked);
    count = r.count;
    out.push(r);
  }
  return out;
}

describe("tap", () => {
  it("opens on the seventh tap and not before", () => {
    const results = tapTimes(TAPS_TO_UNLOCK);
    expect(results.slice(0, -1).every((r) => !r.unlocked)).toBe(true);
    expect(results.at(-1)?.unlocked).toBe(true);
  });

  it("stays quiet through the early taps", () => {
    // An accidental double-tap on a version number should say nothing at all.
    const results = tapTimes(4);
    expect(results.map((r) => r.countdown)).toEqual([null, null, null, 3]);
  });

  it("counts down over the last few", () => {
    const results = tapTimes(TAPS_TO_UNLOCK);
    expect(results.map((r) => r.countdown)).toEqual([
      null,
      null,
      null,
      3,
      2,
      1,
      null, // the unlock announces itself instead
    ]);
  });

  it("does nothing once unlocked, rather than counting again", () => {
    // The unlock persists, so a later visit starts at zero taps. Telling
    // someone they are "3 steps away" from what they already have would be
    // nonsense, and re-announcing the unlock would be worse.
    const results = tapTimes(TAPS_TO_UNLOCK + 2, true);
    expect(results.every((r) => !r.unlocked && r.countdown === null)).toBe(true);
    expect(results.at(-1)?.count).toBe(0);
  });
});

describe("betaSettingsVisible", () => {
  it("is hidden by default", () => {
    expect(betaSettingsVisible({ unlocked: false, betaOn: false })).toBe(false);
  });

  it("opens once unlocked", () => {
    expect(betaSettingsVisible({ unlocked: true, betaOn: false })).toBe(true);
  });

  it("never hides the switch from someone who already has beta on", () => {
    // The regression this exists for: hiding the category from an existing
    // beta user strands them with the features on, the app looking broken,
    // and the off switch behind a gesture nobody told them about.
    expect(betaSettingsVisible({ unlocked: false, betaOn: true })).toBe(true);
  });
});

describe("canRelock", () => {
  it("is offered once unlocked with beta off", () => {
    expect(canRelock({ unlocked: true, betaOn: false })).toBe(true);
  });

  it("is not offered while beta is on, where it could not work", () => {
    // The category stays visible on `betaOn` alone, so the button would
    // appear to do nothing — and making it work by switching beta off would
    // be a control labelled "hide" that changes what the app does.
    expect(canRelock({ unlocked: true, betaOn: true })).toBe(false);
  });

  it("is not offered to someone who never unlocked", () => {
    expect(canRelock({ unlocked: false, betaOn: false })).toBe(false);
  });
});
