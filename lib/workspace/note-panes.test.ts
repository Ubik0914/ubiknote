import { describe, expect, it } from "vitest";

import {
  dropSide,
  evenOut,
  layOut,
  moveDivider,
  paneIds,
  parseLayout,
  splitPane,
  withoutPane,
  type PaneNode,
} from "@/lib/workspace/note-panes";

const box = { x: 0, y: 0, w: 1200, h: 800 };
const at = (root: PaneNode, id: string) => layOut(root, box).panes.get(id);

describe("splitPane", () => {
  it("halves a pane on the side asked for", () => {
    const root = splitPane("a", "a", "left", "b");
    expect(at(root, "b")).toEqual({ x: 0, y: 0, w: 600, h: 800 });
    expect(at(splitPane(root, "a", "bottom", "c"), "c")).toEqual({ x: 600, y: 400, w: 600, h: 400 });
  });

  it("keeps panes side by side in one row", () => {
    const root = splitPane(splitPane("a", "a", "right", "b"), "b", "right", "c");
    expect(root).toEqual({ dir: "row", parts: ["a", "b", "c"], sizes: [0.5, 0.25, 0.25] });
  });
});

describe("withoutPane", () => {
  it("gives the room to those beside it and joins what is left", () => {
    let root = splitPane("a", "a", "right", "b");
    root = splitPane(root, "b", "bottom", "c");
    root = splitPane(root, "c", "right", "d");
    const left = withoutPane(root, "b")!;
    expect(left).toEqual({ dir: "row", parts: ["a", "c", "d"], sizes: [0.5, 0.25, 0.25] });
    expect(withoutPane(splitPane("a", "a", "right", "b"), "b")).toBe("a");
    expect(withoutPane("a", "a")).toBeNull();
  });
});

describe("borders", () => {
  const root = splitPane(splitPane("a", "a", "right", "b"), "b", "right", "c");
  const first = layOut(root, box).dividers[0];

  it("stop where a pane would be too small to read", () => {
    const moved = moveDivider(root, first, 10);
    expect(at(moved, "a")!.w).toBe(240);
    expect(at(moved, "c")).toEqual(at(root, "c"));
    const nested = splitPane(splitPane(root, "a", "bottom", "x"), "x", "right", "y");
    expect(at(moveDivider(nested, layOut(nested, box).dividers.at(-2)!, 10), "a")!.w).toBe(480);
  });

  it("even out every part of their row", () => {
    expect(paneIds(root).map((id) => at(evenOut(root, first), id)!.w)).toEqual([400, 400, 400]);
  });
});

describe("dropSide", () => {
  const big = { x: 0, y: 0, w: 1000, h: 800 };
  it("is the nearest side, or the middle", () => {
    expect(dropSide(big, big, 20, 400)).toBe("left");
    expect(dropSide(big, big, 500, 790)).toBe("bottom");
    expect(dropSide(big, big, 500, 400)).toBe("into");
  });
  it("offers no side that would be too small", () => {
    const narrow = { x: 0, y: 0, w: 470, h: 800 };
    expect(dropSide(narrow, narrow, 5, 400)).toBe("into");
    expect(dropSide(narrow, narrow, 5, 20)).toBe("top");
  });
});

describe("parseLayout", () => {
  const raw = (v: unknown) => parseLayout(JSON.stringify(v), "/local");
  it("takes back what was kept", () => {
    const root = splitPane("a", "a", "right", "b");
    const l = raw({ root, active: "b", hrefs: { a: "/local/note/A.md", b: "/local" } })!;
    expect(l.active).toBe("b");
    expect(l.panes.a).toEqual({ src: "/local/note/A.md", href: "/local/note/A.md" });
  });
  it("opens no address from outside the workspace, and refuses what it cannot draw", () => {
    expect(raw({ root: "a", active: "a", hrefs: { a: "javascript:alert(1)" } })!.panes.a.src).toBe("/local");
    expect(raw({ root: "a", active: "x", hrefs: { a: "/localhost" } })!.panes.a.src).toBe("/local");
    expect(raw({ root: { dir: "row", parts: ["a", "a"], sizes: [0.5, 0.5] } })).toBeNull();
    expect(raw({ root: { dir: "row", parts: ["a"], sizes: [1] } })).toBeNull();
    expect(parseLayout("{", "/local")).toBeNull();
  });
});
