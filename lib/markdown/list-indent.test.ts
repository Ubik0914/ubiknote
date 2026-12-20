import { describe, expect, it } from "vitest";

import { indentListItem, outdentListItem } from "@/lib/markdown/list-indent";

const lines = (s: string) => s.split("\n");
const text = (l: string[] | null) => (l ? l.join("\n") : null);

describe("indentListItem", () => {
  it("nests an ordered item at the text column of the one above, from 1", () => {
    const src = lines("1. 店舗\n2. \n3. 紹介\n4. x");
    expect(text(indentListItem(src, 3))).toBe("1. 店舗\n2. \n3. 紹介\n   1. x");
  });

  it("continues a nested list that is already there", () => {
    const src = lines("1. a\n   1. b\n2. c\n3. d");
    expect(text(indentListItem(src, 2))).toBe("1. a\n   1. b\n   2. c\n2. d");
  });

  it("renumbers the items after it at the old level", () => {
    const src = lines("1. a\n2. b\n3. c");
    expect(text(indentListItem(src, 1))).toBe("1. a\n   1. b\n2. c");
  });

  it("takes the item's own sub-items with it", () => {
    const src = lines("1. a\n2. b\n   1. c\n3. d");
    expect(text(indentListItem(src, 1))).toBe("1. a\n   1. b\n      1. c\n2. d");
  });

  it("nests a bullet under a bullet's text column", () => {
    expect(text(indentListItem(lines("- a\n- b"), 1))).toBe("- a\n  - b");
  });

  it("does nothing for the first item", () => {
    expect(indentListItem(lines("1. a\n2. b"), 0)).toBeNull();
    expect(indentListItem(lines("para\n- a"), 1)).toBeNull();
  });

  it("keeps a top-level list's own start number", () => {
    const src = lines("5. a\n6. b\n7. c");
    expect(text(indentListItem(src, 1))).toBe("5. a\n   1. b\n6. c");
  });
});

describe("outdentListItem", () => {
  it("brings a nested item back out after its parent", () => {
    const src = lines("1. a\n   1. b\n2. c");
    expect(text(outdentListItem(src, 1))).toBe("1. a\n2. b\n3. c");
  });

  it("makes the nested siblings after it its sub-items, numbered from 1", () => {
    const src = lines("1. a\n   1. b\n   2. c\n   3. d");
    expect(text(outdentListItem(src, 2))).toBe("1. a\n   1. b\n2. c\n   1. d");
  });

  it("does nothing at the top level", () => {
    expect(outdentListItem(lines("1. a"), 0)).toBeNull();
  });
});
