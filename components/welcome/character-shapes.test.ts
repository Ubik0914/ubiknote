import { describe, expect, it } from "vitest";

import { BODY_D, DROOP_CONTOUR, THREAT_CONTOUR } from "./character-shapes";

// The rig moves the outline's points by their order in BODY_D. If the path is
// redrawn with a different number of points, the threat and droop offsets
// land on the wrong part of the body (or nowhere) without any error.
describe("character shapes", () => {
  const points = BODY_D.match(/(-?\d+(?:\.\d+)?)\s+(-?\d+(?:\.\d+)?)/g) ?? [];

  it("has a point for every offset the poses name", () => {
    const highest = Math.max(
      ...Object.keys(THREAT_CONTOUR).map(Number),
      ...Object.keys(DROOP_CONTOUR).map(Number),
    );
    expect(highest).toBeLessThan(points.length);
  });

  it("is one closed path of cubics, which topY() in the engine reads", () => {
    expect(BODY_D.startsWith("M ")).toBe(true);
    expect(BODY_D.trim().endsWith("Z")).toBe(true);
    expect(BODY_D).not.toMatch(/[LQAHVS]/);
  });
});
