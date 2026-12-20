// A font for the OG images that can actually draw the text on them.
//
// The docs are written in Japanese, and `next/og` ships only a Latin face —
// so a title like 「利用規約」 renders as a row of tofu boxes. Nothing in the
// repo or in node_modules has CJK coverage either (checked: @vercel/og
// bundles Geist, and next/font's downloads live in .next under names that
// aren't an API).
//
// So the font is fetched from Google Fonts with the `text=` parameter, which
// returns a face subsetted to exactly the characters asked for — a few KB
// rather than a few MB. The stale User-Agent is deliberate: Google serves
// woff2 to anything modern, and satori (what ImageResponse draws with) reads
// ttf/otf/woff but not woff2. An old UA gets truetype.
//
// These image routes are statically generated at build time, so this runs
// once per build per image, not per request. If it fails anyway the caller
// draws without a custom font: a Latin-only image is a worse image, a failed
// image route is a broken preview.

const SUBSET_UA = "Mozilla/5.0 (Windows NT 6.1)";

export type OgFont = {
  name: string;
  data: ArrayBuffer;
  weight: 400 | 700;
  style: "normal";
};

/**
 * A Noto Sans JP subset covering `text`, or null when it can't be fetched.
 * `text` should be every string that will appear in the image — anything
 * missing from the subset falls back to tofu just as surely as no font at all.
 */
export async function loadOgFont(
  text: string,
  weight: 400 | 700 = 700,
): Promise<OgFont | null> {
  if (!text.trim()) return null;
  try {
    const cssUrl =
      `https://fonts.googleapis.com/css2?family=Noto+Sans+JP:wght@${weight}` +
      `&text=${encodeURIComponent(text)}`;
    const cssRes = await fetch(cssUrl, { headers: { "User-Agent": SUBSET_UA } });
    if (!cssRes.ok) return null;
    const css = await cssRes.text();
    const url = css.match(/src:\s*url\((https:\/\/[^)]+)\)\s*format\('truetype'\)/)?.[1];
    if (!url) return null;
    const fontRes = await fetch(url);
    if (!fontRes.ok) return null;
    return {
      name: "Noto Sans JP",
      data: await fontRes.arrayBuffer(),
      weight,
      style: "normal",
    };
  } catch {
    return null;
  }
}
