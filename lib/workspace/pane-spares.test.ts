import { describe, expect, it } from "vitest";

import { spareLimit, wantedSpares } from "./pane-spares";

describe("wantedSpares", () => {
  const tabs = ["a", "b", "c", "d", "e"];
  it("has the page's own note first, then its neighbours", () => {
    expect(wantedSpares([{ tabs, shown: "c" }], { onPage: true, limit: 4 })).toEqual(["c", "b", "d", "a"]);
  });
  it("leaves out what the panes show, and takes from each in turn", () => {
    const strips = [
      { tabs: ["a", "b", "c"], shown: "a" },
      { tabs: ["d", "e"], shown: "e" },
    ];
    expect(wantedSpares(strips, { onPage: false, limit: 9 })).toEqual(["b", "d", "c"]);
  });
  it("puts a dragged note before all others", () => {
    expect(wantedSpares([{ tabs, shown: "a" }], { onPage: true, first: "z", limit: 3 })).toEqual(["z", "a", "b"]);
  });
  it("starts from the newest tab on the home", () => {
    expect(wantedSpares([{ tabs, shown: null }], { onPage: true, limit: 2 })).toEqual(["e", "d"]);
    expect(wantedSpares([], { onPage: true, limit: 2 })).toEqual([]);
  });
});

it("keeps fewer on a small device", () => {
  expect(spareLimit(4)).toBeLessThan(spareLimit(8));
  expect(spareLimit(undefined)).toBe(spareLimit(8));
});
