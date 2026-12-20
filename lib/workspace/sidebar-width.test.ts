import { describe, expect, it } from "vitest";

import {
  clampSidebarWidth,
  fitSidebarCap,
  fitSidebarWidth,
  SIDEBAR_DEFAULT_WIDTH,
  SIDEBAR_FIT_PADDING,
  SIDEBAR_MAX_WIDTH,
  SIDEBAR_MIN_WIDTH,
} from "@/lib/workspace/sidebar-width";

/** A roomy laptop, where a quarter is 350px. */
const WINDOW = 1400;

describe("clampSidebarWidth", () => {
  it("keeps a width between the two ends", () => {
    expect(clampSidebarWidth(300)).toBe(300);
    expect(clampSidebarWidth(10)).toBe(SIDEBAR_MIN_WIDTH);
    expect(clampSidebarWidth(9000)).toBe(SIDEBAR_MAX_WIDTH);
  });

  it("rounds, and answers with the default for a non-number", () => {
    expect(clampSidebarWidth(300.4)).toBe(300);
    expect(clampSidebarWidth(Number.NaN)).toBe(SIDEBAR_DEFAULT_WIDTH);
    expect(clampSidebarWidth(Number.POSITIVE_INFINITY)).toBe(SIDEBAR_DEFAULT_WIDTH);
  });
});

describe("fitSidebarCap", () => {
  it("is a quarter of the window", () => {
    expect(fitSidebarCap(1400)).toBe(350);
    expect(fitSidebarCap(1024)).toBe(256);
  });

  it("stays inside the fixed bounds on a very small or very wide screen", () => {
    expect(fitSidebarCap(600)).toBe(SIDEBAR_MIN_WIDTH);
    expect(fitSidebarCap(4000)).toBe(SIDEBAR_MAX_WIDTH);
  });

  it("falls back to the maximum when the window width is unknown", () => {
    expect(fitSidebarCap(0)).toBe(SIDEBAR_MAX_WIDTH);
    expect(fitSidebarCap(Number.NaN)).toBe(SIDEBAR_MAX_WIDTH);
  });
});

describe("fitSidebarWidth", () => {
  it("fits the longest row, with room for the row's own padding", () => {
    expect(fitSidebarWidth([120, 300, 90], WINDOW)).toBe(300 + SIDEBAR_FIT_PADDING);
  });

  it("stops at a quarter of the window rather than at the maximum", () => {
    // One absurd filename must not hand the file list half the screen.
    expect(fitSidebarWidth([5000], WINDOW)).toBe(350);
    expect(fitSidebarWidth([5000], 4000)).toBe(SIDEBAR_MAX_WIDTH);
  });

  it("will not go under the minimum", () => {
    expect(fitSidebarWidth([20], WINDOW)).toBe(SIDEBAR_MIN_WIDTH);
  });

  it("goes back to the default when there is nothing on screen to measure", () => {
    // An empty workspace, or a sidebar tab that is not the file list.
    expect(fitSidebarWidth([], WINDOW)).toBe(SIDEBAR_DEFAULT_WIDTH);
    expect(fitSidebarWidth([0, 0], WINDOW)).toBe(SIDEBAR_DEFAULT_WIDTH);
  });

  it("ignores rows that measured as nothing", () => {
    // A row that is display:none reports a width of zero; it is not on screen,
    // so it has no say in what "fits".
    expect(fitSidebarWidth([0, 240, Number.NaN], WINDOW)).toBe(240 + SIDEBAR_FIT_PADDING);
  });
});
