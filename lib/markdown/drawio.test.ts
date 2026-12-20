import { describe, expect, it } from "vitest";

import { drawioToSvg } from "./drawio";

const svgOf = (r: ReturnType<typeof drawioToSvg>): string => {
  if ("error" in r) throw new Error(`expected svg, got error: ${r.error}`);
  return r.svg;
};

const MODEL = (inner: string) =>
  `<mxGraphModel><root><mxCell id="0"/><mxCell id="1" parent="0"/>${inner}</root></mxGraphModel>`;

describe("drawioToSvg", () => {
  it("renders a bare mxGraphModel with a labelled box", () => {
    const xml = MODEL(
      `<mxCell id="2" value="Hello" style="rounded=1" vertex="1" parent="1">` +
        `<mxGeometry x="40" y="40" width="120" height="60" as="geometry"/></mxCell>`,
    );
    const svg = svgOf(drawioToSvg(xml));
    expect(svg).toContain("<svg");
    expect(svg).toContain("<rect");
    expect(svg).toContain("Hello");
    // rounded=1 → non-zero corner radius.
    expect(svg).toMatch(/rx="(?!0\.0)/);
  });

  it("unwraps the <mxfile><diagram> wrapper", () => {
    const xml =
      `<mxfile><diagram name="Page-1">` +
      MODEL(
        `<mxCell id="2" value="X" style="ellipse" vertex="1" parent="1">` +
          `<mxGeometry x="0" y="0" width="80" height="80" as="geometry"/></mxCell>`,
      ) +
      `</diagram></mxfile>`;
    const svg = svgOf(drawioToSvg(xml));
    expect(svg).toContain("<ellipse");
  });

  it("renders a rhombus for the rhombus style", () => {
    const xml = MODEL(
      `<mxCell id="2" value="?" style="rhombus" vertex="1" parent="1">` +
        `<mxGeometry x="0" y="0" width="80" height="80" as="geometry"/></mxCell>`,
    );
    expect(svgOf(drawioToSvg(xml))).toContain("<polygon");
  });

  it("draws an edge with an arrowhead between two nodes", () => {
    const xml = MODEL(
      `<mxCell id="2" value="A" vertex="1" parent="1"><mxGeometry x="0" y="0" width="80" height="40" as="geometry"/></mxCell>` +
        `<mxCell id="3" value="B" vertex="1" parent="1"><mxGeometry x="200" y="0" width="80" height="40" as="geometry"/></mxCell>` +
        `<mxCell id="4" edge="1" parent="1" source="2" target="3"><mxGeometry relative="1" as="geometry"/></mxCell>`,
    );
    const svg = svgOf(drawioToSvg(xml));
    expect(svg).toContain("<path");
    // Arrowhead is a filled polygon.
    expect(svg).toContain("<polygon");
  });

  it("places an edge label near the midpoint, not at a node", () => {
    const xml = MODEL(
      `<mxCell id="2" vertex="1" parent="1"><mxGeometry x="0" y="0" width="80" height="40" as="geometry"/></mxCell>` +
        `<mxCell id="3" vertex="1" parent="1"><mxGeometry x="400" y="0" width="80" height="40" as="geometry"/></mxCell>` +
        `<mxCell id="4" value="then" edge="1" parent="1" source="2" target="3"><mxGeometry relative="1" as="geometry"/></mxCell>`,
    );
    const svg = svgOf(drawioToSvg(xml));
    const m = /<tspan x="([\d.]+)"[^>]*>then<\/tspan>/.exec(svg);
    expect(m).not.toBeNull();
    // Nodes span x∈[0,80] and x∈[400,480]; the midpoint label sits between them.
    const x = Number(m![1]);
    expect(x).toBeGreaterThan(150);
    expect(x).toBeLessThan(330);
  });

  it("honours fillColor / strokeColor from the style", () => {
    const xml = MODEL(
      `<mxCell id="2" value="C" style="fillColor=#ffcc00;strokeColor=#ff0000" vertex="1" parent="1">` +
        `<mxGeometry x="0" y="0" width="80" height="40" as="geometry"/></mxCell>`,
    );
    const svg = svgOf(drawioToSvg(xml));
    expect(svg).toContain('fill="#ffcc00"');
    expect(svg).toContain('stroke="#ff0000"');
  });

  it("reduces an HTML label with <br> to wrapped plain text", () => {
    const xml = MODEL(
      `<mxCell id="2" value="&lt;b&gt;Line1&lt;/b&gt;&lt;br&gt;Line2" style="html=1" vertex="1" parent="1">` +
        `<mxGeometry x="0" y="0" width="120" height="60" as="geometry"/></mxCell>`,
    );
    const svg = svgOf(drawioToSvg(xml));
    expect(svg).toContain("Line1");
    expect(svg).toContain("Line2");
    // The bold tag itself must not survive into the SVG.
    expect(svg).not.toContain("<b>");
  });

  it("escapes special characters that survive into the label text", () => {
    const xml = MODEL(
      `<mxCell id="2" value="Tom &amp; Jerry 3 &gt; 2" vertex="1" parent="1">` +
        `<mxGeometry x="0" y="0" width="160" height="40" as="geometry"/></mxCell>`,
    );
    const svg = svgOf(drawioToSvg(xml));
    // The decoded "&" and ">" are re-escaped in the SVG output.
    expect(svg).toContain("Tom &amp; Jerry 3 &gt; 2");
  });

  it("keeps label text readable on a light fill even in dark mode", () => {
    const xml = MODEL(
      `<mxCell id="2" value="Node" style="fillColor=#dae8fc" vertex="1" parent="1">` +
        `<mxGeometry x="0" y="0" width="120" height="40" as="geometry"/></mxCell>`,
    );
    // Light pastel fill → dark label, regardless of page theme.
    expect(svgOf(drawioToSvg(xml, true))).toContain('fill="#1f1f1f"');
  });

  it("picks dark-theme defaults when dark=true", () => {
    const xml = MODEL(
      `<mxCell id="2" value="D" vertex="1" parent="1"><mxGeometry x="0" y="0" width="80" height="40" as="geometry"/></mxCell>`,
    );
    const light = svgOf(drawioToSvg(xml, false));
    const dark = svgOf(drawioToSvg(xml, true));
    expect(light).toContain('fill="#ffffff"');
    expect(dark).toContain('fill="#2b2b2b"');
  });

  it("detects a compressed diagram and returns a helpful error", () => {
    const xml =
      `<mxfile><diagram name="Page-1">7VtRc5s4EP41fnTGYAz2Y5w0d525pnfN3fXuUQbZ1hUQJ4Tj+H79rQABgY1x</diagram></mxfile>`;
    const r = drawioToSvg(xml);
    expect("error" in r && r.error).toMatch(/compressed/i);
  });

  it("errors on empty input", () => {
    expect(drawioToSvg("   ")).toEqual({ error: "Empty diagram" });
  });

  it("errors when there is no mxGraphModel", () => {
    const r = drawioToSvg("<note>not a diagram</note>");
    expect("error" in r && r.error).toMatch(/No <mxGraphModel>/);
  });

  it("errors when the model has no renderable shapes", () => {
    const r = drawioToSvg(MODEL(""));
    expect("error" in r && r.error).toMatch(/no shapes/i);
  });
});
