import { describe, expect, it } from "vitest";

import {
  caretDistance,
  caretMotionPlan,
  glideDuration,
  MAX_GLIDE_PX,
  shouldGlide,
  trailBar,
  TRAIL_MIN_PX,
} from "@/lib/markdown/caret-motion";

const at = (left: number, top: number, height = 20) => ({ left, top, height });

describe("glideDuration", () => {
  it("stays between the floor and the ceiling", () => {
    expect(glideDuration(0)).toBe(90);
    expect(glideDuration(-5)).toBe(90);
    expect(glideDuration(10_000)).toBe(220);
    for (const d of [1, 8, 40, 200, 320]) {
      expect(glideDuration(d)).toBeGreaterThanOrEqual(90);
      expect(glideDuration(d)).toBeLessThanOrEqual(220);
    }
  });

  it("takes longer for further, but not proportionally", () => {
    expect(glideDuration(100)).toBeGreaterThan(glideDuration(10));
    expect(glideDuration(300)).toBeGreaterThan(glideDuration(100));
    // Ten times the distance, nowhere near ten times the wait.
    expect(glideDuration(300)).toBeLessThan(glideDuration(30) * 3);
  });

  it("survives a nonsense distance", () => {
    expect(glideDuration(Number.NaN)).toBe(90);
    expect(glideDuration(Number.POSITIVE_INFINITY)).toBe(90);
  });
});

describe("caretDistance / shouldGlide", () => {
  it("measures centre to centre, so equal lines are a horizontal move", () => {
    expect(caretDistance(at(10, 40), at(40, 40))).toBe(30);
    expect(caretDistance(at(10, 40), at(10, 60))).toBe(20);
  });

  it("glides within reach and not beyond it", () => {
    expect(shouldGlide(at(0, 0), at(30, 0))).toBe(true);
    expect(shouldGlide(at(0, 0), at(MAX_GLIDE_PX, 0))).toBe(true);
    expect(shouldGlide(at(0, 0), at(MAX_GLIDE_PX + 1, 0))).toBe(false);
  });

  it("does not glide when nothing moved", () => {
    expect(shouldGlide(at(12, 40), at(12, 40))).toBe(false);
  });
});

describe("trailBar", () => {
  it("points along the move, from where the caret was", () => {
    const bar = trailBar(at(10, 40), at(110, 40));
    expect(bar).toEqual({ left: 10, top: 40, width: 100, height: 20, angle: 0 });
  });

  it("angles downwards when the caret drops a line", () => {
    const bar = trailBar(at(100, 40), at(100, 80));
    expect(bar?.angle).toBeCloseTo(Math.PI / 2);
    expect(bar?.width).toBeCloseTo(40);
    // Still anchored to the old centre, so rotating about its left edge sweeps
    // it onto the new one.
    expect(bar?.left).toBe(100);
    expect(bar?.top).toBe(40);
  });

  it("angles backwards for a move to the left", () => {
    const bar = trailBar(at(100, 40), at(40, 40));
    expect(Math.abs(bar?.angle ?? 0)).toBeCloseTo(Math.PI);
    expect(bar?.width).toBeCloseTo(60);
  });

  it("says nothing for a move of a character or two", () => {
    expect(trailBar(at(10, 40), at(10 + TRAIL_MIN_PX - 1, 40))).toBeNull();
    expect(trailBar(at(10, 40), at(10, 40))).toBeNull();
  });

  it("says nothing for a jump across the document", () => {
    expect(trailBar(at(0, 0), at(0, MAX_GLIDE_PX + 50))).toBeNull();
  });

  it("takes the thinner of the two heights, so a heading does not fatten it", () => {
    expect(trailBar(at(0, 0, 36), at(80, 0, 20))?.height).toBe(20);
    expect(trailBar(at(0, 0, 20), at(80, 0, 36))?.height).toBe(20);
  });

  it("falls back to a usable height when one side reports none", () => {
    expect(trailBar(at(0, 0, 0), at(80, 0, 20))?.height).toBe(20);
  });
});

describe("caretMotionPlan", () => {
  it("reads the setting", () => {
    expect(caretMotionPlan(false, false)).toEqual({ glide: false, trail: false });
    expect(caretMotionPlan(true, false)).toEqual({ glide: true, trail: true });
  });

  it("stops everything when motion is turned down, whatever the setting says", () => {
    expect(caretMotionPlan(true, true)).toEqual({ glide: false, trail: false });
    expect(caretMotionPlan(false, true)).toEqual({ glide: false, trail: false });
  });
});
