// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from "vitest";

import {
  readLayout,
  readLocalActivity,
  readPins,
  readViews,
  recordLocalWrite,
  recordView,
  togglePin,
  writeLayout,
} from "@/lib/workspace/home-store";

beforeEach(() => localStorage.clear());

describe("home-store", () => {
  it("keeps views per workspace", () => {
    recordView("o", "r", "A.md", 10);
    recordView("o", "other", "B.md", 20);
    expect(readViews("o", "r")).toEqual({ "A.md": 10 });
  });

  it("toggles pins", () => {
    expect(togglePin("o", "r", "A.md")).toBe(true);
    expect(togglePin("o", "r", "B.md")).toBe(true);
    expect(togglePin("o", "r", "A.md")).toBe(false);
    expect(readPins("o", "r")).toEqual(["B.md"]);
  });

  it("reconciles a saved layout with the sections that exist", () => {
    writeLayout({ order: ["b", "gone", "a"], hidden: ["a", "gone"] });
    expect(readLayout(["a", "b", "c"])).toEqual({ order: ["b", "c", "a"], hidden: ["a"] });
  });

  it("counts a note once per day however often it is saved", () => {
    const day = new Date(2026, 11, 8, 10);
    recordLocalWrite("A.md", true, day);
    recordLocalWrite("A.md", false, day);
    recordLocalWrite("B.md", false, day);
    expect(readLocalActivity()).toEqual({ written: { "2026-12-08": 2 }, created: { "2026-12-08": 1 } });
  });
});
