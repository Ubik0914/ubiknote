// Every font the app offers for the note, the interface and code blocks, in
// one list. The settings schema's valid values, the picker's options, the CSS
// classes that switch a font on (fontCatalogCss, written into the page's head
// by app/layout.tsx) and which web fonts to fetch are all read from here, so
// adding a font is one entry.
//
// Two kinds:
//  - **System stacks**: names of fonts an OS ships, falling back down the
//    list. Nothing is downloaded; offline they render the same.
//  - **Web fonts** (`google`): fetched from Google Fonts, and only once one is
//    chosen (lib/workspace/web-fonts.ts). Each falls back to a system stack of
//    the same kind, which is also what shows offline or before it arrives.

import { workspaceFontName } from "./workspace-fonts";

/** "file" is the workspace's own font files, listed first. */
export type FontGroup = "file" | "system" | "japanese" | "latin" | "mono";

export type FontEntry = {
  /** Stored in settings.json and used in class names: lowercase, a-z0-9-. */
  value: string;
  /** Shown in the picker. A font's own name is not translated. */
  label: string;
  group: FontGroup;
  /** The CSS font-family list, becoming `--wsd-stack-<value>`. */
  stack: string;
  /** Google Fonts family and weights (`400;700`), for a web font. */
  google?: { family: string; weights?: string };
};

const SANS_FALLBACK = `var(--wsd-stack-gothic)`;
const SERIF_FALLBACK = `var(--wsd-stack-mincho-jp)`;
const MONO_FALLBACK = `var(--wsd-stack-mono)`;

function web(
  value: string,
  family: string,
  group: FontGroup,
  fallback: string,
  weights?: string,
): FontEntry {
  return { value, label: family, group, stack: `"${family}", ${fallback}`, google: { family, weights } };
}

export const FONT_CATALOG: readonly FontEntry[] = [
  // ── On the device ──────────────────────────────────────────────────────
  {
    value: "system",
    label: "Default",
    group: "system",
    stack: `var(--font-sans), -apple-system, BlinkMacSystemFont, "Segoe UI", "Hiragino Kaku Gothic ProN", "Hiragino Sans", "Yu Gothic Medium", "Yu Gothic", Meiryo, sans-serif`,
  },
  {
    value: "gothic",
    label: "Gothic",
    group: "system",
    stack: `"Hiragino Sans", "Hiragino Kaku Gothic ProN", "Yu Gothic Medium", "Yu Gothic", YuGothic, "Noto Sans CJK JP", "Noto Sans JP", Meiryo, sans-serif`,
  },
  {
    value: "mincho-jp",
    label: "Mincho",
    group: "system",
    stack: `"Hiragino Mincho ProN", "Yu Mincho", YuMincho, "Noto Serif CJK JP", "Noto Serif JP", "MS PMincho", serif`,
  },
  {
    value: "serif",
    label: "Serif",
    group: "system",
    stack: `ui-serif, Georgia, "Hiragino Mincho ProN", "Yu Mincho", YuMincho, serif`,
  },
  {
    value: "rounded",
    label: "Rounded",
    group: "system",
    stack: `ui-rounded, "Hiragino Maru Gothic ProN", "Segoe UI", sans-serif`,
  },
  {
    value: "humanist",
    label: "Humanist",
    group: "system",
    stack: `Optima, Candara, "Gill Sans", "Segoe UI", "Hiragino Sans", "Yu Gothic", sans-serif`,
  },
  {
    value: "geometric",
    label: "Geometric",
    group: "system",
    stack: `"Avenir Next", Avenir, Montserrat, "Century Gothic", Futura, "Hiragino Sans", "Yu Gothic", sans-serif`,
  },
  {
    value: "classic",
    label: "Classic",
    group: "system",
    stack: `"Times New Roman", Times, "Hiragino Mincho ProN", "Yu Mincho", serif`,
  },
  {
    value: "slab",
    label: "Slab",
    group: "system",
    stack: `"American Typewriter", Rockwell, Charter, "Yu Mincho", serif`,
  },
  {
    value: "condensed",
    label: "Condensed",
    group: "system",
    stack: `"Helvetica Neue Condensed", "Arial Narrow", "Yu Gothic", sans-serif`,
  },
  {
    value: "handwriting",
    label: "Handwriting",
    group: "system",
    stack: `"Segoe Print", "Bradley Hand", "Chalkboard SE", "Comic Sans MS", cursive`,
  },
  {
    value: "elegant",
    label: "Elegant",
    group: "system",
    stack: `Didot, "Bodoni MT", Georgia, "Hiragino Mincho ProN", serif`,
  },
  {
    value: "mono",
    label: "Monospace",
    group: "system",
    stack: `var(--font-mono), "SFMono-Regular", Menlo, Consolas, "Liberation Mono", monospace`,
  },
  {
    value: "typewriter",
    label: "Typewriter",
    group: "system",
    stack: `"Courier New", Courier, "MS Gothic", monospace`,
  },
  {
    // A specific installed font rather than an OS stack: it renders as Hack
    // Nerd Font only where that is installed, and as Monospace elsewhere.
    value: "hack",
    label: "Hack Nerd Font",
    group: "system",
    stack: `"Hack Nerd Font", "Hack Nerd Font Mono", var(--font-mono), "SFMono-Regular", Menlo, Consolas, "Liberation Mono", monospace`,
  },

  // ── Japanese web fonts ─────────────────────────────────────────────────
  web("noto-sans-jp", "Noto Sans JP", "japanese", SANS_FALLBACK, "400;700"),
  web("noto-serif-jp", "Noto Serif JP", "japanese", SERIF_FALLBACK, "400;700"),
  web("biz-udpgothic", "BIZ UDPGothic", "japanese", SANS_FALLBACK, "400;700"),
  web("biz-udpmincho", "BIZ UDPMincho", "japanese", SERIF_FALLBACK, "400;700"),
  web("zen-kaku-gothic", "Zen Kaku Gothic New", "japanese", SANS_FALLBACK, "400;700"),
  web("zen-maru-gothic", "Zen Maru Gothic", "japanese", SANS_FALLBACK, "400;700"),
  {
    // Already bundled for the docs (app/layout.tsx, next/font), so it needs
    // no request to Google: the files come from this app.
    value: "zen-old-mincho",
    label: "Zen Old Mincho",
    group: "japanese",
    stack: `var(--font-zen-old-mincho), ${SERIF_FALLBACK}`,
  },
  web("shippori-mincho", "Shippori Mincho", "japanese", SERIF_FALLBACK, "400;700"),
  web("m-plus-1", "M PLUS 1", "japanese", SANS_FALLBACK, "400;700"),
  web("m-plus-rounded", "M PLUS Rounded 1c", "japanese", SANS_FALLBACK, "400;700"),
  web("kosugi-maru", "Kosugi Maru", "japanese", SANS_FALLBACK),
  web("sawarabi-mincho", "Sawarabi Mincho", "japanese", SERIF_FALLBACK),
  web("klee-one", "Klee One", "japanese", SANS_FALLBACK, "400;600"),
  web("yomogi", "Yomogi", "japanese", SANS_FALLBACK),
  web("dotgothic16", "DotGothic16", "japanese", SANS_FALLBACK),

  // ── Latin web fonts (Japanese text falls back to the system's) ─────────
  web("inter", "Inter", "latin", SANS_FALLBACK, "400;700"),
  web("atkinson", "Atkinson Hyperlegible", "latin", SANS_FALLBACK, "400;700"),
  web("lora", "Lora", "latin", SERIF_FALLBACK, "400;700"),
  web("merriweather", "Merriweather", "latin", SERIF_FALLBACK, "400;700"),
  web("source-serif", "Source Serif 4", "latin", SERIF_FALLBACK, "400;700"),
  web("literata", "Literata", "latin", SERIF_FALLBACK, "400;700"),

  // ── Monospace web fonts ────────────────────────────────────────────────
  web("jetbrains-mono", "JetBrains Mono", "mono", MONO_FALLBACK, "400;700"),
  web("fira-code", "Fira Code", "mono", MONO_FALLBACK, "400;700"),
  web("ibm-plex-mono", "IBM Plex Mono", "mono", MONO_FALLBACK, "400;700"),
  web("source-code-pro", "Source Code Pro", "mono", MONO_FALLBACK, "400;700"),
];

export const FONT_VALUES: readonly string[] = FONT_CATALOG.map((f) => f.value);

export const FONT_GROUPS: readonly FontGroup[] = ["file", "system", "japanese", "latin", "mono"];

/**
 * Whether a stored font choice is one the app can apply: a catalog font, or
 * a workspace's own font file (`file:<name>`, lib/workspace/workspace-fonts.ts).
 */
export function isFontValue(value: unknown): value is string {
  return typeof value === "string" && (FONT_VALUES.includes(value) || workspaceFontName(value) !== null);
}

export function fontEntry(value: string): FontEntry | undefined {
  return FONT_CATALOG.find((f) => f.value === value);
}

/** The three class families that switch a font on, each for one token. */
const FAMILIES = [
  ["wsd-font", "--wsd-note-font"],
  ["wsd-ui", "--wsd-ui-font"],
  ["wsd-code", "--wsd-code-font"],
] as const;

/**
 * The stylesheet the catalog stands for: a `--wsd-stack-<value>` per font on
 * :root, and `.wsd-font-<value>` / `.wsd-ui-<value>` / `.wsd-code-<value>`
 * pointing each token at it. Written into the page's head, so a stored choice
 * applies in the first paint as the hand-written rules did.
 */
export function fontCatalogCss(): string {
  const stacks = FONT_CATALOG.map((f) => `--wsd-stack-${f.value}:${f.stack};`).join("");
  const classes = FONT_CATALOG.flatMap((f) =>
    FAMILIES.map(([prefix, token]) => `.${prefix}-${f.value}{${token}:var(--wsd-stack-${f.value});}`),
  ).join("");
  return `:root{${stacks}}${classes}`;
}
