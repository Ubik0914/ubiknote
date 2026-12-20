import { describe, expect, it } from "vitest";

import {
  bounds,
  colorOf,
  edgePath,
  facingSide,
  fitView,
  groupMembers,
  isCanvasPath,
  parseCanvas,
  serializeCanvas,
} from "@/lib/canvas/json-canvas";

// A canvas as Obsidian writes it, with a key this app does not know.
const OBSIDIAN = `{
	"nodes":[
		{"id":"a1","type":"text","text":"# Idea\\nsome text","x":-200,"y":-100,"width":250,"height":120,"color":"4"},
		{"id":"b2","type":"file","file":"Notes/Plan.md","x":200,"y":-100,"width":400,"height":400},
		{"id":"c3","type":"link","url":"https://example.com","x":200,"y":400,"width":400,"height":300},
		{"id":"g4","type":"group","label":"Box","x":-260,"y":-160,"width":380,"height":260},
		{"id":"z9","type":"mystery","x":0,"y":0,"width":1,"height":1},
		{"id":"p5","type":"text","text":"plugin","x":0,"y":600,"width":100,"height":60,"pluginData":{"keep":true}}
	],
	"edges":[
		{"id":"e1","fromNode":"a1","fromSide":"right","toNode":"b2","toSide":"left","toEnd":"arrow","label":"leads to"},
		{"id":"e2","fromNode":"a1","toNode":"gone"}
	],
	"metadata":{"version":"1.0"}
}`;

describe("parseCanvas", () => {
  it("reads an Obsidian canvas and keeps what it does not draw", () => {
    const r = parseCanvas(OBSIDIAN);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.canvas.nodes.map((n) => n.id)).toEqual(["a1", "b2", "c3", "g4", "p5"]);
    expect(r.canvas.edges.map((e) => e.id)).toEqual(["e1"]);
    expect(r.skipped.nodes).toHaveLength(1);
    expect(r.skipped.edges).toHaveLength(1);
    const back = JSON.parse(serializeCanvas(r.canvas, r.skipped));
    expect(back.metadata).toEqual({ version: "1.0" });
    expect(back.nodes.find((n: { id: string }) => n.id === "p5").pluginData).toEqual({ keep: true });
    expect(back.nodes).toHaveLength(6);
    expect(back.edges).toHaveLength(2);
  });
  it("refuses what is not a canvas, accepts an empty file", () => {
    expect(parseCanvas("[]").ok).toBe(false);
    expect(parseCanvas('{"nodes":1}').ok).toBe(false);
    expect(parseCanvas("nope").ok).toBe(false);
    expect(parseCanvas("").ok).toBe(true);
    expect(isCanvasPath("a/B.canvas")).toBe(true);
  });
});

describe("geometry", () => {
  const a = { x: 0, y: 0, width: 100, height: 50 };
  const b = { x: 300, y: 0, width: 100, height: 50 };
  it("connects facing sides", () => {
    expect(facingSide(a, b)).toBe("right");
    expect(facingSide(b, a)).toBe("left");
    const p = edgePath(a, b);
    expect(p.start).toEqual({ x: 100, y: 25 });
    expect(p.end).toEqual({ x: 300, y: 25 });
    expect(p.mid).toEqual({ x: 200, y: 25 });
  });
  it("fits and groups", () => {
    expect(bounds([a, b])).toEqual({ x: 0, y: 0, width: 400, height: 50 });
    const v = fitView({ x: 0, y: 0, width: 400, height: 50 }, 800, 600);
    expect(v.zoom).toBeCloseTo(1.5);
    expect(groupMembers({ id: "g", x: -10, y: -10, width: 200, height: 100 }, [{ id: "a", ...a }, { id: "b", ...b }])).toEqual(["a"]);
    expect(colorOf("4")).toBe("#08b94e");
    expect(colorOf("#123456")).toBe("#123456");
    expect(colorOf("javascript:x")).toBeNull();
  });
});
