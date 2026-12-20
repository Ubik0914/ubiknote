// A small, dependency-free renderer for draw.io / diagrams.net diagrams. It
// turns the mxGraph XML those tools produce (an <mxGraphModel> of <mxCell>s,
// optionally wrapped in <mxfile><diagram>) into a self-contained SVG string —
// no external viewer script, no CDN, so it renders offline exactly like the
// bundled Mermaid path. It intentionally covers the common vocabulary (boxes,
// rounded boxes, ellipses, rhombi, edges with arrows/waypoints, and text
// labels) that hand-authored mind maps and simple flowcharts use, rather than
// re-implementing mxGraph's full geometry engine. Anything it can't place is
// skipped; a diagram with nothing renderable (or the compressed payload draw.io
// writes by default) returns an error the caller shows instead.
//
// Runs in plain Node too (no DOMParser), so the parser is a tiny quote-aware
// XML reader — enough for the regular, machine- or carefully-hand-written XML
// mxGraph emits.

export type DrawioResult = { svg: string } | { error: string };

type XmlNode = {
  tag: string;
  attrs: Record<string, string>;
  children: XmlNode[];
};

const ENTITIES: Record<string, string> = {
  lt: "<",
  gt: ">",
  amp: "&",
  quot: '"',
  apos: "'",
  nbsp: " ",
};

function decodeEntities(s: string): string {
  return s.replace(/&(#x?[0-9a-fA-F]+|[a-zA-Z]+);/g, (m, body: string) => {
    if (body[0] === "#") {
      const code =
        body[1] === "x" || body[1] === "X"
          ? parseInt(body.slice(2), 16)
          : parseInt(body.slice(1), 10);
      return Number.isFinite(code) ? String.fromCodePoint(code) : m;
    }
    return ENTITIES[body] ?? m;
  });
}

// Minimal XML → tree. Skips declarations/comments/CDATA and text nodes (mxGraph
// keeps its data in attributes). Returns a synthetic root whose children are the
// document's top-level elements.
function parseXml(src: string): XmlNode {
  const root: XmlNode = { tag: "#root", attrs: {}, children: [] };
  const stack: XmlNode[] = [root];
  let i = 0;
  const n = src.length;
  while (i < n) {
    const lt = src.indexOf("<", i);
    if (lt === -1) break;
    i = lt;
    // Skip comments and CDATA wholesale.
    if (src.startsWith("<!--", i)) {
      const end = src.indexOf("-->", i + 4);
      i = end === -1 ? n : end + 3;
      continue;
    }
    if (src.startsWith("<![CDATA[", i)) {
      const end = src.indexOf("]]>", i + 9);
      i = end === -1 ? n : end + 3;
      continue;
    }
    if (src.startsWith("<?", i) || src.startsWith("<!", i)) {
      const end = src.indexOf(">", i + 2);
      i = end === -1 ? n : end + 1;
      continue;
    }
    // Find the tag's closing '>' while ignoring any inside quoted attributes.
    let j = i + 1;
    let quote: string | null = null;
    for (; j < n; j++) {
      const c = src[j];
      if (quote) {
        if (c === quote) quote = null;
      } else if (c === '"' || c === "'") {
        quote = c;
      } else if (c === ">") {
        break;
      }
    }
    if (j >= n) break;
    const raw = src.slice(i + 1, j).trim();
    i = j + 1;
    if (raw[0] === "/") {
      // Closing tag: pop to the matching ancestor (tolerate mismatches).
      const name = raw.slice(1).trim().toLowerCase();
      for (let k = stack.length - 1; k > 0; k--) {
        if (stack[k].tag === name) {
          stack.length = k;
          break;
        }
      }
      continue;
    }
    const selfClose = raw.endsWith("/");
    const body = selfClose ? raw.slice(0, -1) : raw;
    const spaceAt = body.search(/[\s/]/);
    const tag = (spaceAt === -1 ? body : body.slice(0, spaceAt)).toLowerCase();
    const node: XmlNode = { tag, attrs: {}, children: [] };
    if (spaceAt !== -1) {
      const attrStr = body.slice(spaceAt);
      const re = /([:\w.-]+)\s*=\s*"([^"]*)"|([:\w.-]+)\s*=\s*'([^']*)'/g;
      let m: RegExpExecArray | null;
      while ((m = re.exec(attrStr))) {
        const key = (m[1] ?? m[3]).toLowerCase();
        const val = decodeEntities(m[2] ?? m[4] ?? "");
        node.attrs[key] = val;
      }
    }
    stack[stack.length - 1].children.push(node);
    if (!selfClose) stack.push(node);
  }
  return root;
}

function findFirst(node: XmlNode, tag: string): XmlNode | null {
  if (node.tag === tag) return node;
  for (const c of node.children) {
    const found = findFirst(c, tag);
    if (found) return found;
  }
  return null;
}

function findAll(node: XmlNode, tag: string, out: XmlNode[] = []): XmlNode[] {
  if (node.tag === tag) out.push(node);
  for (const c of node.children) findAll(c, tag, out);
  return out;
}

/** Parse an mxGraph `style` string ("ellipse;fillColor=#fff;...") into a map. */
function parseStyle(style: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const part of style.split(";")) {
    const p = part.trim();
    if (!p) continue;
    const eq = p.indexOf("=");
    if (eq === -1) out[p.toLowerCase()] = "1"; // bare flag/shape, e.g. "ellipse"
    else out[p.slice(0, eq).trim().toLowerCase()] = p.slice(eq + 1).trim();
  }
  return out;
}

type Vertex = {
  id: string;
  x: number;
  y: number;
  w: number;
  h: number;
  label: string;
  style: Record<string, string>;
};

type Edge = {
  source: string | null;
  target: string | null;
  sourcePoint: Pt | null;
  targetPoint: Pt | null;
  points: Pt[];
  label: string;
  style: Record<string, string>;
};

type Pt = { x: number; y: number };

const num = (v: string | undefined, d = 0): number => {
  const n = Number(v);
  return Number.isFinite(n) ? n : d;
};

// draw.io stores rich labels as HTML; reduce to plain text for a faithful,
// injection-safe label (the SVG is built by escaping these strings).
function labelToText(value: string): string {
  return decodeEntities(
    value
      .replace(/<br\s*\/?>/gi, "\n")
      .replace(/<\/(p|div|li)>/gi, "\n")
      .replace(/<[^>]+>/g, ""),
  )
    .replace(/ /g, " ")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function esc(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

type Theme = {
  fill: string;
  stroke: string;
  text: string;
};

// Wrap `text` to roughly `width` px at `fontSize`, honouring explicit newlines.
function wrapLabel(text: string, width: number, fontSize: number): string[] {
  const maxChars = Math.max(4, Math.floor(width / (fontSize * 0.58)));
  const lines: string[] = [];
  for (const para of text.split("\n")) {
    if (para === "") {
      lines.push("");
      continue;
    }
    let line = "";
    for (const word of para.split(/\s+/)) {
      const candidate = line ? `${line} ${word}` : word;
      if (candidate.length > maxChars && line) {
        lines.push(line);
        line = word;
      } else {
        line = candidate;
      }
    }
    if (line) lines.push(line);
  }
  return lines.length ? lines : [""];
}

function renderLabel(
  cx: number,
  cy: number,
  width: number,
  text: string,
  color: string,
  fontSize: number,
): string {
  if (!text) return "";
  const lines = wrapLabel(text, Math.max(width - 8, 16), fontSize);
  const lineH = fontSize * 1.25;
  const top = cy - ((lines.length - 1) * lineH) / 2;
  const tspans = lines
    .map(
      (ln, k) =>
        `<tspan x="${cx.toFixed(1)}" y="${(top + k * lineH).toFixed(1)}">${esc(ln)}</tspan>`,
    )
    .join("");
  return (
    `<text text-anchor="middle" dominant-baseline="central" ` +
    `font-family="inherit" font-size="${fontSize}" fill="${esc(color)}">${tspans}</text>`
  );
}

// Relative luminance (0–255) of a #rgb / #rrggbb colour, or null if unparseable.
function luminance(hex: string): number | null {
  const m = /^#?([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/.exec(hex.trim());
  if (!m) return null;
  let h = m[1];
  if (h.length === 3) h = h[0] + h[0] + h[1] + h[1] + h[2] + h[2];
  const r = parseInt(h.slice(0, 2), 16);
  const g = parseInt(h.slice(2, 4), 16);
  const b = parseInt(h.slice(4, 6), 16);
  return 0.299 * r + 0.587 * g + 0.114 * b;
}

// Black or white text for legibility on `fill`, falling back to the theme text
// colour when the fill isn't a parseable hex.
function contrastText(fill: string, theme: Theme): string {
  const lum = luminance(fill);
  if (lum === null) return theme.text;
  return lum > 140 ? "#1f1f1f" : "#f5f5f5";
}

function renderVertex(v: Vertex, theme: Theme): string {
  const s = v.style;
  const fill = s.fillcolor && s.fillcolor !== "none" ? s.fillcolor : theme.fill;
  const noFill = s.fillcolor === "none";
  const stroke =
    s.strokecolor && s.strokecolor !== "none" ? s.strokecolor : theme.stroke;
  // Default label colour tracks the shape's fill (draw.io keeps dark text on a
  // light pastel even in dark mode); only transparent shapes fall back to the
  // page-theme text colour.
  const fontColor =
    s.fontcolor || (noFill ? theme.text : contrastText(fill, theme));
  const fontSize = num(s.fontsize, 12);
  const dash = s.dashed === "1" ? ` stroke-dasharray="6 4"` : "";
  const cx = v.x + v.w / 2;
  const cy = v.y + v.h / 2;
  const fillAttr = noFill ? "none" : esc(fill);
  const common = `fill="${fillAttr}" stroke="${esc(stroke)}" stroke-width="1"${dash}`;
  let shape: string;
  if (s.ellipse) {
    shape = `<ellipse cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" rx="${(v.w / 2).toFixed(1)}" ry="${(v.h / 2).toFixed(1)}" ${common}/>`;
  } else if (s.rhombus) {
    const pts = `${cx},${v.y} ${v.x + v.w},${cy} ${cx},${v.y + v.h} ${v.x},${cy}`;
    shape = `<polygon points="${pts}" ${common}/>`;
  } else {
    const rx = s.rounded === "1" ? Math.min(12, v.w / 4, v.h / 4) : 0;
    shape = `<rect x="${v.x.toFixed(1)}" y="${v.y.toFixed(1)}" width="${v.w.toFixed(1)}" height="${v.h.toFixed(1)}" rx="${rx.toFixed(1)}" ${common}/>`;
  }
  return shape + renderLabel(cx, cy, v.w, v.label, fontColor, fontSize);
}

// Clip the segment from `from` toward `to` at the boundary of `from`'s box, so
// an arrow touches the shape edge instead of its centre.
function clipToBox(from: Vertex, to: Pt): Pt {
  const cx = from.x + from.w / 2;
  const cy = from.y + from.h / 2;
  const dx = to.x - cx;
  const dy = to.y - cy;
  if (dx === 0 && dy === 0) return { x: cx, y: cy };
  const hw = from.w / 2;
  const hh = from.h / 2;
  const scale = 1 / Math.max(Math.abs(dx) / hw, Math.abs(dy) / hh);
  return { x: cx + dx * scale, y: cy + dy * scale };
}

// The point halfway along a polyline by cumulative length — where an edge label
// sits, rather than at a segment endpoint.
function midpointOf(pts: Pt[]): Pt {
  if (pts.length === 0) return { x: 0, y: 0 };
  if (pts.length === 1) return pts[0];
  let total = 0;
  const segLen: number[] = [];
  for (let k = 1; k < pts.length; k++) {
    const l = Math.hypot(pts[k].x - pts[k - 1].x, pts[k].y - pts[k - 1].y);
    segLen.push(l);
    total += l;
  }
  let target = total / 2;
  for (let k = 0; k < segLen.length; k++) {
    if (target <= segLen[k] || k === segLen.length - 1) {
      const t = segLen[k] === 0 ? 0 : target / segLen[k];
      return {
        x: pts[k].x + (pts[k + 1].x - pts[k].x) * t,
        y: pts[k].y + (pts[k + 1].y - pts[k].y) * t,
      };
    }
    target -= segLen[k];
  }
  return pts[pts.length - 1];
}

function renderEdge(e: Edge, vmap: Map<string, Vertex>, theme: Theme): string {
  const src = e.source ? vmap.get(e.source) : undefined;
  const tgt = e.target ? vmap.get(e.target) : undefined;
  const center = (v: Vertex): Pt => ({ x: v.x + v.w / 2, y: v.y + v.h / 2 });

  const startAnchor = src ? center(src) : e.sourcePoint;
  const endAnchor = tgt ? center(tgt) : e.targetPoint;
  if (!startAnchor || !endAnchor) return "";

  const mids = e.points;
  const firstTowards = mids[0] ?? endAnchor;
  const lastTowards = mids[mids.length - 1] ?? startAnchor;
  const start = src ? clipToBox(src, firstTowards) : startAnchor;
  const end = tgt ? clipToBox(tgt, lastTowards) : endAnchor;

  const pts = [start, ...mids, end];
  const stroke =
    e.style.strokecolor && e.style.strokecolor !== "none"
      ? e.style.strokecolor
      : theme.stroke;
  const dash = e.style.dashed === "1" ? ` stroke-dasharray="6 4"` : "";
  const d = pts
    .map((p, k) => `${k === 0 ? "M" : "L"} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`)
    .join(" ");

  // Arrowhead at the target end unless explicitly disabled (endArrow=none).
  let arrow = "";
  if (e.style.endarrow !== "none") {
    const prev = pts[pts.length - 2];
    const ang = Math.atan2(end.y - prev.y, end.x - prev.x);
    const size = 9;
    const a1 = ang + Math.PI - 0.4;
    const a2 = ang + Math.PI + 0.4;
    const p1 = `${(end.x + size * Math.cos(a1)).toFixed(1)},${(end.y + size * Math.sin(a1)).toFixed(1)}`;
    const p2 = `${(end.x + size * Math.cos(a2)).toFixed(1)},${(end.y + size * Math.sin(a2)).toFixed(1)}`;
    arrow = `<polygon points="${end.x.toFixed(1)},${end.y.toFixed(1)} ${p1} ${p2}" fill="${esc(stroke)}"/>`;
  }

  const line = `<path d="${d}" fill="none" stroke="${esc(stroke)}" stroke-width="1"${dash}/>`;
  let label = "";
  if (e.label) {
    const mid = midpointOf(pts);
    const fontColor = e.style.fontcolor || theme.text;
    label =
      `<rect x="${(mid.x - e.label.length * 3.4 - 3).toFixed(1)}" y="${(mid.y - 9).toFixed(1)}" ` +
      `width="${(e.label.length * 6.8 + 6).toFixed(1)}" height="18" fill="${esc(theme.fill)}" opacity="0.85"/>` +
      renderLabel(mid.x, mid.y, e.label.length * 7 + 8, e.label, fontColor, num(e.style.fontsize, 11));
  }
  return line + arrow + label;
}

/**
 * Render draw.io / mxGraph XML to a standalone SVG string, or return an error
 * message for empty, unparseable, or compressed (non-XML) input.
 */
export function drawioToSvg(input: string, dark = false): DrawioResult {
  const source = input.trim();
  if (!source) return { error: "Empty diagram" };

  const root = parseXml(source);
  const model = findFirst(root, "mxgraphmodel");
  if (!model) {
    const diagram = findFirst(root, "diagram");
    if (diagram) {
      // draw.io's default save deflate+base64-encodes the model inside
      // <diagram>. We only render plain XML, so point the user at the escape
      // hatch (Extras ▸ Edit Diagram gives the uncompressed <mxGraphModel>).
      return {
        error:
          "This looks like a compressed draw.io diagram. Paste the uncompressed XML from Extras ▸ Edit Diagram.",
      };
    }
    return { error: "No <mxGraphModel> found" };
  }

  const cells = findAll(model, "mxcell");
  const vertices: Vertex[] = [];
  const edges: Edge[] = [];

  for (const cell of cells) {
    const a = cell.attrs;
    const style = parseStyle(a.style ?? "");
    const geom = cell.children.find((c) => c.tag === "mxgeometry");
    if (a.vertex === "1") {
      if (!geom) continue;
      vertices.push({
        id: a.id ?? "",
        x: num(geom.attrs.x),
        y: num(geom.attrs.y),
        w: num(geom.attrs.width, 80),
        h: num(geom.attrs.height, 40),
        label: labelToText(a.value ?? ""),
        style,
      });
    } else if (a.edge === "1") {
      const pts: Pt[] = [];
      let sourcePoint: Pt | null = null;
      let targetPoint: Pt | null = null;
      if (geom) {
        for (const g of geom.children) {
          if (g.tag === "mxpoint") {
            const p = { x: num(g.attrs.x), y: num(g.attrs.y) };
            if (g.attrs.as === "sourcepoint") sourcePoint = p;
            else if (g.attrs.as === "targetpoint") targetPoint = p;
          } else if (g.tag === "array" && g.attrs.as === "points") {
            for (const pt of g.children) {
              if (pt.tag === "mxpoint")
                pts.push({ x: num(pt.attrs.x), y: num(pt.attrs.y) });
            }
          }
        }
      }
      edges.push({
        source: a.source ?? null,
        target: a.target ?? null,
        sourcePoint,
        targetPoint,
        points: pts,
        label: labelToText(a.value ?? ""),
        style,
      });
    }
  }

  if (vertices.length === 0 && edges.length === 0)
    return { error: "Diagram has no shapes to render" };

  const vmap = new Map<string, Vertex>();
  for (const v of vertices) vmap.set(v.id, v);

  // Bounds over every vertex box and every explicit edge point.
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  const extend = (x: number, y: number) => {
    minX = Math.min(minX, x);
    minY = Math.min(minY, y);
    maxX = Math.max(maxX, x);
    maxY = Math.max(maxY, y);
  };
  for (const v of vertices) {
    extend(v.x, v.y);
    extend(v.x + v.w, v.y + v.h);
  }
  for (const e of edges) {
    for (const p of [e.sourcePoint, e.targetPoint, ...e.points]) {
      if (p) extend(p.x, p.y);
    }
  }
  if (!Number.isFinite(minX)) return { error: "Diagram has no geometry" };

  const pad = 16;
  const width = Math.max(1, maxX - minX) + pad * 2;
  const height = Math.max(1, maxY - minY) + pad * 2;

  const theme: Theme = dark
    ? { fill: "#2b2b2b", stroke: "#c8c8c8", text: "#e6e6e6" }
    : { fill: "#ffffff", stroke: "#1f1f1f", text: "#1f1f1f" };

  // Edges under vertices so arrows tuck behind boxes.
  const body =
    edges.map((e) => renderEdge(e, vmap, theme)).join("") +
    vertices.map((v) => renderVertex(v, theme)).join("");

  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${(minX - pad).toFixed(1)} ${(minY - pad).toFixed(1)} ${width.toFixed(1)} ${height.toFixed(1)}" ` +
    `width="${width.toFixed(0)}" height="${height.toFixed(0)}" role="img">${body}</svg>`;

  return { svg };
}
