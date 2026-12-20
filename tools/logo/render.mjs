// Draws every icon the app serves from `tools/logo/character.svg`.
//
// The character is white line art on transparency, delivered as an SVG. Every
// icon is rendered from that vector at its own size — no 512px raster in the
// middle — so a 16px favicon is drawn at 16px rather than shrunk from a big
// picture:
//
//   node tools/logo/render.mjs
//
// There is no image library in this project and no build step for assets, so
// the drawing is done by the one renderer the repo already depends on for its
// probes — a headless browser — on a canvas.
//
// Outputs (the sizes `app/manifest.ts` and the TWA manifest ask for):
//   app/icon.png                    512   rounded tile, the browser's icon
//   app/favicon.ico              16/32/48 rounded tile, PNG-in-ICO
//   app/icon.ico                 16/32/48/128/256
//   public/icon-512.png             512   full-bleed ground
//   public/icon-192.png             192   full-bleed ground
//   app/apple-icon.png              180   full-bleed ground
//   public/icon-maskable-{192,512}.png    full-bleed, smaller mark
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { chromium } from "../perf/browser.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, "..", "..");
const SOURCE = join(here, "character.svg");

// The app's own dark ground (`--background`, app/globals.css), which is also
// what `app/manifest.ts` gives Android as the splash screen's background: the
// splash draws the tile in the middle of that colour, so they must match.
const GROUND = "#0a0a0a";

// Every icon is on the ground, browser icons included. The character is white:
// on its own, in a light tab strip or bookmark bar, it would be white on white
// and not there at all. So the browser's icons are a rounded tile of the dark
// ground, the way an app icon reads in a tab, and the installed ones are the
// full square a launcher rounds or crops itself.
//
// How much of the icon the character takes, by its larger side:
//   - FAVICON: large, because at 16px every pixel of margin is a pixel less
//     of character.
//   - TILE: the browser tile at 512 and the installed icons.
//   - MASKABLE: small enough that the whole character stays inside the safe
//     zone (a circle of 80% of the width) whatever shape the launcher cuts.
const FAVICON_SCALE = 0.78;
const TILE_SCALE = 0.68;
const MASKABLE_SCALE = 0.56;
/** Corner radius of the rounded browser tile, as a share of its side. */
const TILE_RADIUS = 0.22;

const OUTPUTS = [
  { file: "app/icon.png", size: 512, shape: "rounded", scale: TILE_SCALE },
  { file: "public/icon-192.png", size: 192, shape: "square", scale: TILE_SCALE },
  { file: "public/icon-512.png", size: 512, shape: "square", scale: TILE_SCALE },
  { file: "app/apple-icon.png", size: 180, shape: "square", scale: TILE_SCALE },
  { file: "public/icon-maskable-192.png", size: 192, shape: "square", scale: MASKABLE_SCALE },
  { file: "public/icon-maskable-512.png", size: 512, shape: "square", scale: MASKABLE_SCALE },
];

// Two .ico files, because Next serves both: `app/favicon.ico` goes to
// `/favicon.ico`, the path a browser probes without being told, and
// `app/icon.ico` is emitted as a `<link rel="icon" sizes="256x256">`.
const FAVICON_SIZES = [16, 32, 48];
const ICON_ICO_SIZES = [16, 32, 48, 128, 256];

const svg = `data:image/svg+xml;base64,${readFileSync(SOURCE).toString("base64")}`;

/** Draws the character on its ground at `size` and hands back the PNG bytes. */
async function render(page, size, { shape, scale }) {
  const dataUrl = await page.evaluate(
    async ({ src, size, shape, scale, ground, radius }) => {
      const img = new Image();
      img.src = src;
      await img.decode();
      // Where the ink is: the SVG's own canvas has uneven margins, so the
      // character is centred by its drawn bounds, measured once at a size big
      // enough to be exact.
      if (!window.__bounds) {
        const n = 1024;
        const probe = document.createElement("canvas");
        probe.width = n;
        probe.height = n;
        const pctx = probe.getContext("2d");
        pctx.drawImage(img, 0, 0, n, n);
        const { data } = pctx.getImageData(0, 0, n, n);
        let x0 = n, y0 = n, x1 = 0, y1 = 0;
        for (let y = 0; y < n; y++) {
          for (let x = 0; x < n; x++) {
            if (data[(y * n + x) * 4 + 3] > 8) {
              if (x < x0) x0 = x;
              if (x > x1) x1 = x;
              if (y < y0) y0 = y;
              if (y > y1) y1 = y;
            }
          }
        }
        window.__bounds = { x: x0 / n, y: y0 / n, w: (x1 - x0 + 1) / n, h: (y1 - y0 + 1) / n };
      }
      const b = window.__bounds;
      const canvas = document.createElement("canvas");
      canvas.width = size;
      canvas.height = size;
      const ctx = canvas.getContext("2d");
      ctx.fillStyle = ground;
      if (shape === "rounded") {
        ctx.beginPath();
        ctx.roundRect(0, 0, size, size, size * radius);
        ctx.fill();
      } else {
        ctx.fillRect(0, 0, size, size);
      }
      ctx.imageSmoothingQuality = "high";
      // The character's larger side is `scale` of the icon; the whole SVG is
      // drawn at the matching size, offset so the character is centred.
      const k = (size * scale) / Math.max(b.w, b.h);
      const ox = (size - b.w * k) / 2 - b.x * k;
      const oy = (size - b.h * k) / 2 - b.y * k;
      ctx.drawImage(img, ox, oy, k, k);
      return canvas.toDataURL("image/png");
    },
    { src: svg, size, shape, scale, ground: GROUND, radius: TILE_RADIUS },
  );
  return Buffer.from(dataUrl.slice(dataUrl.indexOf(",") + 1), "base64");
}

/** An .ico is a tiny header plus the PNGs themselves — no encoder needed. */
function ico(images) {
  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0); // reserved
  header.writeUInt16LE(1, 2); // 1 = icon
  header.writeUInt16LE(images.length, 4);
  let offset = header.length + images.length * 16;
  const entries = images.map(({ size, png }) => {
    const entry = Buffer.alloc(16);
    entry.writeUInt8(size === 256 ? 0 : size, 0);
    entry.writeUInt8(size === 256 ? 0 : size, 1);
    entry.writeUInt16LE(1, 4); // colour planes
    entry.writeUInt16LE(32, 6); // bits per pixel
    entry.writeUInt32LE(png.length, 8);
    entry.writeUInt32LE(offset, 12);
    offset += png.length;
    return entry;
  });
  return Buffer.concat([header, ...entries, ...images.map((i) => i.png)]);
}

const browser = await (await chromium()).launch();
const page = await browser.newPage();
// A page of our own, so the canvas is not tainted by a cross-origin read.
await page.setContent("<body></body>", { waitUntil: "load" });

for (const { file, size, shape, scale } of OUTPUTS) {
  writeFileSync(join(root, file), await render(page, size, { shape, scale }));
  console.log(`${file}  ${size}px  ${shape}`);
}

// One render per size, shared between the two files: the small sizes take the
// larger favicon scale, the big ones the tile's.
const pngs = new Map();
for (const size of new Set([...FAVICON_SIZES, ...ICON_ICO_SIZES])) {
  pngs.set(size, await render(page, size, { shape: "rounded", scale: size <= 48 ? FAVICON_SCALE : TILE_SCALE }));
}
for (const [file, sizes] of [
  ["app/favicon.ico", FAVICON_SIZES],
  ["app/icon.ico", ICON_ICO_SIZES],
]) {
  writeFileSync(join(root, file), ico(sizes.map((size) => ({ size, png: pngs.get(size) }))));
  console.log(`${file}  ${sizes.join("/")}px`);
}

await browser.close();
