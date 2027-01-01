import { describe, expect, it } from "vitest";

import { crumbsOf, foldCrumbs } from "@/lib/workspace/breadcrumbs";

const names = (list: { name: string }[]) => list.map((c) => c.name);

describe("crumbsOf", () => {
  it("names each folder with its own path, and a note at the top has none", () => {
    expect(crumbsOf("work/minutes/Weekly.md")).toEqual([
      { name: "work", path: "work" },
      { name: "minutes", path: "work/minutes" },
    ]);
    expect(crumbsOf("Weekly.md")).toEqual([]);
  });
});

describe("foldCrumbs", () => {
  const crumbs = crumbsOf("a/b/c/d/Note.md");

  it("hides nothing that fits", () => {
    expect(foldCrumbs(crumbs, 4, false).hidden).toEqual([]);
  });

  it("leaves out the middle on a desktop and the top on a phone", () => {
    const wide = foldCrumbs(crumbs, 2, false);
    expect([names(wide.head), names(wide.hidden), names(wide.tail)]).toEqual([["a"], ["b", "c"], ["d"]]);
    const phone = foldCrumbs(crumbs, 2, true);
    expect([names(phone.head), names(phone.hidden), names(phone.tail)]).toEqual([[], ["a", "b"], ["c", "d"]]);
  });

  it("always keeps the note's own folder", () => {
    expect(names(foldCrumbs(crumbs, 1, false).tail)).toEqual(["d"]);
  });
});
