import { headers } from "next/headers";
import type { MetadataRoute } from "next";

import {
  DEFAULT_BACKGROUND,
  loadThemeBackground,
  loadAppConfig,
} from "@/lib/axisnote/config";
import { BRAND } from "@/lib/branding";

// Web App Manifest (App Router file-based metadata). Next injects the
// `<link rel="manifest">` automatically, so no manual <head> wiring is needed.
// Icons are drawn from `tools/logo/character.svg` by `tools/logo/render.mjs`
// (see the plain and maskable variants).
//
// A manifest carries one background colour and one theme colour — the format
// has no light/dark variants — and they are what an installed app launches
// into: the splash Android paints before the first frame arrives. White for a
// person who keeps their phone dark is a flash of the wrong app, every launch.
//
// So the manifest is rendered per request, from the workspace's own appearance
// (`.axisnote/appearance.json`) and the CSS theme it names — the colour the
// app really opens into, not the two built-in values. Its `baseColorScheme`
// decides which side; only "auto" falls through to the OS, read from the
// `Sec-CH-Prefers-Color-Scheme` client hint that `next.config.ts` asks for
// with `Accept-CH`. A browser that does not send it gets the light side, which
// is what everyone got before. Manifest.js is a Route Handler cached by
// default; reading a header is what makes this one dynamic, and it is one
// small request at install and launch.
//
// That is now `theme_color` only. The splash's `background_color` is fixed to
// the black the installed icon is drawn on (SPLASH_BACKGROUND below): the
// splash shows that icon in the middle of the background, and a theme's own
// ground there — Tomorrow's dark grey — put a black square in a grey screen.
//
// None of it can be changed afterwards: these colours are read when the app is
// installed, and a later re-fetch is the browser's business, not ours. That is
// the difference from the `theme-color` metas below, which `<ThemeColorSync>`
// re-points whenever the in-app theme changes.
//
// From the first frame on, the `theme-color` metas (light/dark defaults in
// `app/layout.tsx`'s `viewport` export) are re-pointed at the app's actual
// background by <ThemeColorSync>, so the installed PWA's system bars follow
// the in-app theme and its CSS themes rather than either of these.
/**
 * The splash screen's background, always: the ground the installed icons are
 * painted on (tools/logo/render.mjs). Android draws that tile in the middle of
 * this colour, so anything else — even another near-black, like Tomorrow's
 * #1d1f21 — shows the tile as a square of a different black. It is also the
 * app's own dark ground and the landing page's, so the splash is the brand's
 * black either way; `theme_color` below still follows the workspace's theme.
 */
const SPLASH_BACKGROUND = "#0a0a0a";

export default async function manifest(): Promise<MetadataRoute.Manifest> {
  const [requestHeaders, config] = await Promise.all([
    headers(),
    loadAppConfig(),
  ]);

  // Which side the app actually opens on. `baseColorScheme` is the workspace's
  // own choice and outranks the OS: pinned to dark on a light phone, asking
  // the client hint would hand back a white splash in front of a dark app —
  // the exact flash this file exists to avoid. Only "auto" defers to the hint.
  const scheme = config.appearance.baseColorScheme;
  const dark =
    scheme === "dark" ||
    (scheme !== "light" &&
      requestHeaders.get("sec-ch-prefers-color-scheme")?.trim() === "dark");

  // And which colour that side is. The built-in values are only right for a
  // workspace running no CSS theme; with one, they are a near miss — Tomorrow's
  // dark is #1d1f21 against the built-in #0a0a0a, close enough to look like a
  // mistake rather than a different app.
  const theme = config.themes.find((t) => t.slug === config.defaultThemeSlug);
  const palette = theme
    ? await loadThemeBackground(theme.dir)
    : { ...DEFAULT_BACKGROUND };
  const background = dark ? palette.dark : palette.light;
  return {
    name: BRAND.name,
    short_name: BRAND.shortName,
    description: BRAND.description,
    start_url: "/",
    display: "standalone",
    // On a desktop, the installed app draws into the title bar: no OS title
    // bar, just the window's own buttons floating over the app's top edge.
    // A browser that does not know it falls back to `display` above. What
    // keeps the app's own controls out from under those buttons — and gives
    // the window something to be dragged by — is `--wsd-titlebar-h` and
    // `.wsd-titlebar-drag` in app/globals.css.
    display_override: ["window-controls-overlay"],
    orientation: "portrait",
    background_color: SPLASH_BACKGROUND,
    theme_color: background,
    icons: [
      { src: "/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      {
        src: "/icon-maskable-192.png",
        sizes: "192x192",
        type: "image/png",
        purpose: "maskable",
      },
      {
        src: "/icon-maskable-512.png",
        sizes: "512x512",
        type: "image/png",
        purpose: "maskable",
      },
    ],
  };
}
