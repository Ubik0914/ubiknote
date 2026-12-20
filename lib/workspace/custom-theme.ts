/**
 * Custom themes: a workspace's own colour themes, kept in its config
 * directory beside its settings.
 *
 *   .workspace-md/themes/<Name>/
 *   ├── manifest.json   name, variants, and the base colours the page edits
 *   └── theme.css       the theme itself, in the same shape as the bundled
 *                       ones under .axisnote/themes (light + `.dark` variant)
 *
 * Both files are plain text in the repository, so a theme can be read, copied
 * and reviewed like any other file. The theme page (components/theme-studio.tsx)
 * writes both; the app applies `theme.css`.
 *
 * Only colours are ever applied. `theme.css` is read back through a strict
 * parser — custom properties from a fixed list, hex values only — and the
 * stylesheet put on the page is rebuilt from what that parser accepted, never
 * the file's own text. A theme can change how the app looks; it cannot add a
 * rule, a selector, a `url()` or an `@import`, whoever wrote the file.
 */

import { WORKSPACE_CONFIG_DIR } from "@/lib/workspace/config-dir";
import { BRAND } from "@/lib/branding";

/** Where custom themes live. */
export const CUSTOM_THEME_DIR = `${WORKSPACE_CONFIG_DIR}/themes`;

/** Theme slugs of custom themes start with this, so they never meet a bundled one. */
export const CUSTOM_THEME_PREFIX = "custom-";

/** The colours the page edits, per variant. Everything else is derived. */
export const THEME_COLOR_KEYS = [
  "background",
  "foreground",
  "primary",
  "link",
  "heading",
  "accent",
  "border",
  "muted",
  "codeBg",
  "danger",
  "warning",
  "success",
] as const;

export type ThemeColorKey = (typeof THEME_COLOR_KEYS)[number];
export type ThemeColors = Record<ThemeColorKey, string>;
export type ThemePalette = { light: ThemeColors; dark: ThemeColors };
export type ThemeMode = "light" | "dark";

/** The app's own look (`:root` / `.dark` in globals.css), as a starting point. */
export const DEFAULT_PALETTE: ThemePalette = {
  light: {
    background: "#ffffff",
    foreground: "#171717",
    primary: "#155dfc",
    link: "#e7000b",
    heading: "#171717",
    accent: "#fb2c36",
    border: "#d4d4d8",
    muted: "#71717a",
    codeBg: "#ececec",
    danger: "#fb2c36",
    warning: "#fe9a00",
    success: "#00bc7d",
  },
  dark: {
    background: "#0a0a0a",
    foreground: "#ededed",
    primary: "#2b7fff",
    link: "#ff6467",
    heading: "#ededed",
    accent: "#fb2c36",
    border: "#3f3f46",
    muted: "#a1a1aa",
    codeBg: "#1b1b1b",
    danger: "#fb2c36",
    warning: "#fe9a00",
    success: "#00bc7d",
  },
};

// ─── Colour arithmetic ─────────────────────────────────────────────────────

const HEX_RE = /^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i;

/** True for `#rgb` and `#rrggbb`. */
export function isHexColor(value: unknown): value is string {
  return typeof value === "string" && HEX_RE.test(value.trim());
}

/** `#rrggbb`, lower case, or null when it is not a colour this module takes. */
export function normalizeHex(value: unknown): string | null {
  if (!isHexColor(value)) return null;
  const v = value.trim().toLowerCase();
  if (v.length === 4) return `#${v[1]}${v[1]}${v[2]}${v[2]}${v[3]}${v[3]}`;
  return v;
}

function rgb(hex: string): [number, number, number] {
  const v = normalizeHex(hex) ?? "#000000";
  return [1, 3, 5].map((i) => parseInt(v.slice(i, i + 2), 16)) as [number, number, number];
}

function toHex([r, g, b]: [number, number, number]): string {
  return `#${[r, g, b]
    .map((c) => Math.round(Math.min(255, Math.max(0, c))).toString(16).padStart(2, "0"))
    .join("")}`;
}

/** `a` laid over `b` at `amount` (0 → b, 1 → a). */
export function mix(a: string, b: string, amount: number): string {
  const [ar, ag, ab] = rgb(a);
  const [br, bg, bb] = rgb(b);
  const t = Math.min(1, Math.max(0, amount));
  return toHex([br + (ar - br) * t, bg + (ag - bg) * t, bb + (ab - bb) * t]);
}

/** Relative luminance, for telling the light end of a pair from the dark one. */
function luminance(hex: string): number {
  const [r, g, b] = rgb(hex).map((c) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** WCAG contrast ratio of two colours, 1–21. */
export function contrastRatio(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

// ─── Deriving the full variable set ────────────────────────────────────────

const WHITE = "#ffffff";
const BLACK = "#000000";

/** A hue's ramp, 50 (lightest) to 950 (darkest), the shape Tailwind's names promise. */
function ramp(base: string, steps: readonly number[]): Record<number, string> {
  const out: Record<number, string> = {};
  const lighter: Record<number, number> = { 50: 0.12, 100: 0.24, 200: 0.42, 300: 0.6, 400: 0.8 };
  const darker: Record<number, number> = { 600: 0.12, 700: 0.28, 800: 0.42, 900: 0.55, 950: 0.68 };
  for (const step of steps) {
    if (step === 500) out[step] = normalizeHex(base) ?? base;
    else if (step < 500) out[step] = mix(base, WHITE, lighter[step]);
    else out[step] = mix(BLACK, base, darker[step]);
  }
  return out;
}

/**
 * Every custom property a theme sets for one variant, from its base colours.
 * The same names the bundled themes set (.axisnote/themes/*), so a custom
 * theme reaches every surface they do.
 */
export function themeVariables(colors: ThemeColors, mode: ThemeMode): Record<string, string> {
  const c = Object.fromEntries(
    THEME_COLOR_KEYS.map((k) => [k, normalizeHex(colors[k]) ?? DEFAULT_PALETTE[mode][k]]),
  ) as ThemeColors;
  const vars: Record<string, string> = {
    "--background": c.background,
    "--foreground": c.foreground,
    "--wsd-link": c.link,
    "--wsd-heading": c.heading,
    "--wsd-accent": c.accent,
    "--wsd-border": c.border,
    "--wsd-muted": c.muted,
    "--wsd-code-bg": c.codeBg,
    "--wsd-pre-bg": mix(c.codeBg, c.background, 0.7),
  };

  // The neutral ramp runs from the light end of the pair to the dark end in
  // both variants: zinc-50 is always the lightest. Light, the page is the
  // light end and zinc-900 is the text; dark, the text is the light end and
  // zinc-900 is the page.
  const light = mode === "light" ? c.background : c.foreground;
  const dark = mode === "light" ? c.foreground : c.background;
  const zinc: Record<number, number> =
    mode === "light"
      ? { 50: 0.04, 100: 0.08, 200: 0.14, 300: 0.25, 400: 0.42, 500: 0.55, 600: 0.66, 700: 0.78, 800: 0.88, 900: 1 }
      : { 50: 0, 100: 0.1, 200: 0.2, 300: 0.38, 400: 0.55, 500: 0.68, 600: 0.8, 700: 0.88, 800: 0.94, 900: 1 };
  for (const [step, t] of Object.entries(zinc)) vars[`--color-zinc-${step}`] = mix(dark, light, t);
  vars["--color-zinc-950"] = mix(BLACK, dark, 0.2);
  vars["--color-white"] = mode === "light" ? mix(WHITE, c.background, 0.6) : c.foreground;

  // The chrome's accent (buttons, selection, focus) — Tailwind's blue.
  for (const [step, v] of Object.entries(ramp(c.primary, [50, 100, 300, 400, 500, 600, 700, 900, 950]))) {
    vars[`--color-blue-${step}`] = v;
  }
  for (const [step, v] of Object.entries(ramp(c.danger, [50, 200, 300, 400, 500, 600, 700, 900, 950]))) {
    vars[`--color-red-${step}`] = v;
  }

  // Warning and success: the shades the app uses, as the bundled themes
  // derive them, but worked out here rather than left to `color-mix()`, so
  // the file holds colours and nothing else.
  for (const [name, base] of [["amber", c.warning], ["emerald", c.success]] as const) {
    vars[`--color-${name}-50`] =
      mode === "light" ? mix(base, c.background, 0.14) : mix(base, WHITE, 0.22);
    vars[`--color-${name}-300`] = mix(base, WHITE, mode === "light" ? 0.55 : 0.72);
    vars[`--color-${name}-400`] = mix(base, WHITE, mode === "light" ? 0.8 : 0.86);
    vars[`--color-${name}-500`] = normalizeHex(base) ?? base;
    vars[`--color-${name}-600`] = mix(base, BLACK, 0.88);
    vars[`--color-${name}-700`] = mix(base, BLACK, 0.7);
    vars[`--color-${name}-950`] =
      mode === "light" ? mix(base, BLACK, 0.4) : mix(base, c.background, 0.26);
  }
  return vars;
}

/**
 * The interface's colour roles (app/globals.css, #473). The studio does not
 * write them — it sets the zinc ramp they default to — but a theme edited by
 * hand may set them directly, light and dark, and they are read like any other.
 */
export const ROLE_VARIABLE_NAMES = [
  "--wsd-ink-strong",
  "--wsd-ink",
  "--wsd-ink-soft",
  "--wsd-ink-secondary",
  "--wsd-ink-muted",
  "--wsd-ink-faint",
  "--wsd-ink-label",
  "--wsd-ink-detail",
  "--wsd-ink-hint",
  "--wsd-line",
  "--wsd-line-subtle",
  "--wsd-line-strong",
  "--wsd-fill",
  "--wsd-fill-soft",
  "--wsd-fill-strong",
] as const;

/** Every name a theme may set — what `parseThemeCss` lets through. */
export const THEME_VARIABLE_NAMES: ReadonlySet<string> = new Set([
  ...Object.keys(themeVariables(DEFAULT_PALETTE.light, "light")),
  ...ROLE_VARIABLE_NAMES,
]);

// ─── Names and paths ───────────────────────────────────────────────────────

const NAME_RE = /^[A-Za-z0-9][A-Za-z0-9 _-]{0,39}$/;

/** A theme's name as the page takes it: letters, digits, spaces, `-` and `_`. */
export function validThemeName(name: string): string | null {
  const trimmed = name.trim().replace(/\s+/g, " ");
  return NAME_RE.test(trimmed) ? trimmed : null;
}

/** The class the theme is switched on by: `theme-custom-<slug>`. */
export function customThemeSlug(dir: string): string {
  const slug = dir
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return `${CUSTOM_THEME_PREFIX}${slug || "theme"}`;
}

export function isCustomThemeSlug(slug: string): boolean {
  return slug.startsWith(CUSTOM_THEME_PREFIX);
}

export function customThemePaths(dir: string): { css: string; manifest: string } {
  const base = `${CUSTOM_THEME_DIR}/${dir}`;
  return { css: `${base}/theme.css`, manifest: `${base}/manifest.json` };
}

export type CustomThemeRef = { dir: string; slug: string; label: string };

/** The custom themes a workspace has: every `<dir>/theme.css` under the themes folder. */
export function customThemesFromPaths(paths: Iterable<string>): CustomThemeRef[] {
  const prefix = `${CUSTOM_THEME_DIR}/`;
  const found: CustomThemeRef[] = [];
  for (const path of paths) {
    if (!path.startsWith(prefix) || !path.endsWith("/theme.css")) continue;
    const dir = path.slice(prefix.length, -"/theme.css".length);
    if (!dir || dir.includes("/") || !validThemeName(dir)) continue;
    found.push({ dir, slug: customThemeSlug(dir), label: dir });
  }
  return found.sort((a, b) => a.label.localeCompare(b.label));
}

// ─── Files ─────────────────────────────────────────────────────────────────

function block(selector: string, vars: Record<string, string>): string {
  const body = Object.entries(vars)
    .map(([name, value]) => `  ${name}: ${value};`)
    .join("\n");
  return `${selector} {\n${body}\n}`;
}

function paletteComment(palette: ThemePalette): string {
  const row = (mode: ThemeMode) =>
    THEME_COLOR_KEYS.map((k) => `${k} ${palette[mode][k]}`).join("  ");
  return ` * Base colours (light): ${row("light")}\n * Base colours (dark):  ${row("dark")}`;
}

/** `theme.css` for a palette: the light variant, then the `.dark` one. */
export function generateThemeCss(name: string, palette: ThemePalette): string {
  const slug = customThemeSlug(name);
  return [
    "/*",
    ` * ${name} — a custom theme for ${BRAND.name}`,
    " * -----------------------------------------------------------------------------",
    " * Made on the theme page. Two variants:",
    ` *   - Light -> active on \`html.theme-${slug}\``,
    ` *   - Dark  -> active on \`html.theme-${slug}.dark\``,
    " *",
    paletteComment(palette),
    " *",
    " * The app reads hex colours for the listed custom properties from this file",
    " * and nothing else; any other rule or value here is ignored.",
    " * -----------------------------------------------------------------------------",
    " */",
    "",
    block(`html.theme-${slug}`, themeVariables(palette.light, "light")),
    "",
    block(`html.theme-${slug}.dark`, themeVariables(palette.dark, "dark")),
    "",
  ].join("\n");
}

/** `manifest.json`: the shape of the bundled ones, plus the base colours. */
export function generateManifest(name: string, palette: ThemePalette): string {
  return `${JSON.stringify(
    {
      name,
      version: "1.0.0",
      author: "",
      description: "A custom theme made on the theme page.",
      variants: ["Light", "Dark"],
      colors: palette,
    },
    null,
    2,
  )}\n`;
}

function paletteFrom(value: unknown): ThemeColors | null {
  if (!value || typeof value !== "object") return null;
  const out: Partial<ThemeColors> = {};
  for (const key of THEME_COLOR_KEYS) {
    const hex = normalizeHex((value as Record<string, unknown>)[key]);
    if (!hex) return null;
    out[key] = hex;
  }
  return out as ThemeColors;
}

/** The base colours a manifest records, or null when it records none it can be trusted for. */
export function parseManifestPalette(text: string): ThemePalette | null {
  try {
    const value = JSON.parse(text) as { colors?: { light?: unknown; dark?: unknown } };
    const light = paletteFrom(value?.colors?.light);
    const dark = paletteFrom(value?.colors?.dark);
    return light && dark ? { light, dark } : null;
  } catch {
    return null;
  }
}

export type ThemeVariables = { light: Record<string, string>; dark: Record<string, string> };

/**
 * What a `theme.css` sets, read strictly: inside `html.theme-<slug>` and
 * `html.theme-<slug>.dark` only, the listed custom properties only, hex
 * values only. Anything else in the file is passed over.
 */
export function parseThemeCss(css: string, slug: string): ThemeVariables {
  const out: ThemeVariables = { light: {}, dark: {} };
  const text = css.replace(/\/\*[\s\S]*?\*\//g, "");
  const blockRe = /([^{}]+)\{([^{}]*)\}/g;
  for (const match of text.matchAll(blockRe)) {
    // The selector is what follows the last statement before the brace: a
    // block can be preceded by `@import …;` or the like, which is not part of it.
    const selector = (match[1].split(";").pop() ?? "").trim().replace(/\s+/g, "");
    const target =
      selector === `html.theme-${slug}`
        ? out.light
        : selector === `html.theme-${slug}.dark`
          ? out.dark
          : null;
    if (!target) continue;
    for (const decl of match[2].split(";")) {
      const m = /^\s*(--[a-z0-9-]+)\s*:\s*(#[0-9a-fA-F]{3,6})\s*$/.exec(decl);
      if (!m || !THEME_VARIABLE_NAMES.has(m[1])) continue;
      const hex = normalizeHex(m[2]);
      if (hex) target[m[1]] = hex;
    }
  }
  return out;
}

/** The stylesheet put on the page for a theme: rebuilt from parsed values only. */
export function themeStylesheet(slug: string, vars: ThemeVariables): string {
  if (!/^custom-[a-z0-9-]+$/.test(slug)) return "";
  const parts: string[] = [];
  if (Object.keys(vars.light).length) parts.push(block(`html.theme-${slug}`, vars.light));
  if (Object.keys(vars.dark).length) parts.push(block(`html.theme-${slug}.dark`, vars.dark));
  return parts.join("\n");
}

/**
 * The base colours to edit a theme from: the manifest's when it has them,
 * else read back out of the variables (a hand-written theme.css), else the
 * app's own.
 */
export function paletteForEditing(manifest: string | null, vars: ThemeVariables): ThemePalette {
  const recorded = manifest ? parseManifestPalette(manifest) : null;
  if (recorded) return recorded;
  const from = (v: Record<string, string>, mode: ThemeMode): ThemeColors => {
    const d = DEFAULT_PALETTE[mode];
    return {
      background: v["--background"] ?? d.background,
      foreground: v["--foreground"] ?? d.foreground,
      primary: v["--color-blue-500"] ?? d.primary,
      link: v["--wsd-link"] ?? d.link,
      heading: v["--wsd-heading"] ?? d.heading,
      accent: v["--wsd-accent"] ?? d.accent,
      border: v["--wsd-border"] ?? d.border,
      muted: v["--wsd-muted"] ?? d.muted,
      codeBg: v["--wsd-code-bg"] ?? d.codeBg,
      danger: v["--color-red-500"] ?? d.danger,
      warning: v["--color-amber-500"] ?? d.warning,
      success: v["--color-emerald-500"] ?? d.success,
    };
  };
  return { light: from(vars.light, "light"), dark: from(vars.dark, "dark") };
}
