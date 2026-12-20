# The logo

`character.svg` is the artwork: the app's character, white line art on
transparency, drawn outside this repo and committed as it was delivered. It is
the only file anyone replaces by hand.

Every icon the app serves is drawn from it:

```
node tools/logo/render.mjs
```

| File | Size | Shape |
| --- | --- | --- |
| `app/icon.png` | 512 | rounded tile |
| `app/favicon.ico` | 16 / 32 / 48 | rounded tile, packed into one file |
| `app/icon.ico` | 16 / 32 / 48 / 128 / 256 | the same, at the sizes a 256 entry is worth having |
| `public/icon-512.png` | 512 | full-bleed ground |
| `public/icon-192.png` | 192 | full-bleed ground |
| `app/apple-icon.png` | 180 | full-bleed ground |
| `public/icon-maskable-192.png`, `-512.png` | 192, 512 | full-bleed ground, smaller character |

The outputs are committed. There is no asset build step in this project, and
adding one would put an image toolchain in everyone's install for files that
change once a year.

## How they are drawn

Nothing in `package.json` can draw a PNG — no sharp, no canvas, no
ImageMagick. What the repo does already have is a headless browser, for the
probes in `tools/perf`, so `render.mjs` borrows that one (`tools/perf/
browser.mjs`, which resolves Playwright from a global install or
`PLAYWRIGHT_MODULE`) and draws the SVG onto a canvas at each icon's own size.
Drawing the vector at 16px, rather than shrinking a large raster, is what keeps
the favicon legible.

The SVG's canvas has uneven margins around the character, so the script finds
the character's drawn bounds through the alpha channel once and centres those.

The `.ico` is assembled by hand afterwards — a six-byte header, a directory
entry per size, and the PNGs themselves, which is less code than a dependency.

## Why every icon has a ground

The character is white. On its own it would be white on white in a light tab
strip or bookmark bar, so the browser's icons (`app/icon.png` and the two
`.ico` files) are a rounded tile of the app's dark ground (`#0a0a0a`), the way
an app icon reads in a tab. The favicon sizes give the character more of the
tile, because at 16px each pixel of margin is a pixel less of character.

An installed icon is a tile in its own right. A home screen or a launcher
expects a filled square and rounds, crops or shadows it, so everything under
`public/` and `app/apple-icon.png` is the full square of ground. `#0a0a0a` is
also what `app/manifest.ts` gives Android as the splash screen's background;
the splash draws the icon in the middle of that colour, so they must match.

The maskable pair goes further: a launcher crops it to whatever shape it
likes, so the character stays inside the inner 80% that every mask shows.

## After changing the artwork

The service worker serves `/icon-*.png` from its cache and refreshes it in the
background, so an installed app shows the new icon from the visit after the
deploy. The animated character above the welcome page's headline
(`components/welcome/character-shapes.ts`) is a separate rig with its own
shapes, and does not follow this file.
