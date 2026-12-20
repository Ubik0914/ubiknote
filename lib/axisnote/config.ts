/**
 * `.websidian` — the app's own config directory, versioned alongside the notes
 * it styles (see `.websidian/README.md`).
 *
 * This module is the **loader** for that directory: it reads and validates the
 * three things the app needs from disk —
 *
 *  - `settings.json`   → app behavior (currently just `betaFeatures`)
 *  - `appearance.json` → the default CSS theme + base color scheme
 *  - `keybindings.json` → keyboard-shortcut overrides (see `./keybindings`)
 *  - `themes/*\/manifest.json` → the catalog of installed CSS themes
 *
 * Before this loader existed those facts were duplicated in the client (the
 * theme list and the `"kanagawa"` default were hardcoded in
 * `components/workspace-shell.tsx` and the pre-paint script in `app/layout.tsx`).
 * Server components now call into here so `.websidian` is the single source of
 * truth, and dropping a new theme directory in is enough to make it appear.
 *
 * It is server-only: reading the filesystem must never happen in the browser
 * bundle, and the `server-only` import makes a build fail if a client component
 * imports it (mirroring `lib/github/*` and `lib/auth/token.ts`).
 *
 * Like `lib/workspace/meta.ts`, parsing is deliberately tolerant: a missing or
 * malformed file falls back to documented defaults rather than throwing, so a
 * workspace is never bricked by a hand-edited config.
 */
import "server-only";

import { existsSync, promises as fs } from "node:fs";
import path from "node:path";

import { DEFAULT_SETTINGS, type AppSettings } from "./settings-schema";
import {
  DEFAULT_APPEARANCE,
  parseAppearance,
  parseJson,
  parseSettings,
  resolveThemeSlug,
  type AppAppearance,
} from "./workspace-config";
import {
  DEFAULT_KEYBINDINGS,
  parseKeybindings,
  type AppKeybindings,
} from "./keybindings";
import { BRAND } from "@/lib/branding";

/**
 * The **app's own** directory, in this repository, holding its bundled CSS
 * themes and the defaults a deployment ships with. Read from the filesystem at
 * request time, never from a workspace.
 *
 * Not to be confused with WORKSPACE_CONFIG_DIR (`.workspace-md`), which is the
 * folder a *vault* keeps its settings in. They were the same name once: a
 * notes repository should not carry a directory named after whichever editor
 * happened to make it, so the vault's was renamed first and this one followed
 * when the app did.
 *
 * That is not only tidiness. While both were `.websidian/`, nothing in a tree
 * could tell the app's own directory from a vault's old one, and opening this
 * repository as a workspace once moved the app's themes into `.workspace-md`
 * and broke the build. A marker file had to be committed to say "this one is
 * the app's". Two different names cannot be confused, and the hazard goes with
 * the collision.
 */
export const APP_CONFIG_DIR = BRAND.appConfigDir;

/**
 * What it was called before this app was renamed.
 *
 * Read when `.axisnote/` is not there, so a deployment still carrying the old
 * directory keeps its themes and its defaults instead of silently falling back
 * to the built-in ones. Nothing writes it; it is a door, not a home.
 */
export const LEGACY_APP_CONFIG_DIR = ".websidian";

// The settings schema lives in `./settings-schema`, which is deliberately *not*
// server-only: the browser needs the same defaults, valid values and clamp
// ranges to render the settings dialog, and when they lived in here the client
// simply copied them (see #469). Re-exported so every existing importer of this
// module keeps working and `.websidian`'s loader stays the one door.
export {
  AUTOSAVE_DELAY_MS_MAX,
  AUTOSAVE_DELAY_MS_MIN,
  DEFAULT_SETTINGS,
  NOTE_FONT_SIZE_MAX,
  NOTE_FONT_SIZE_MIN,
  NOTE_WIDTH_MAX,
  NOTE_WIDTH_MIN,
  SETTINGS_SCHEMA,
  SETTING_KEYS,
  VALID_FOLDER_ICONS,
  VALID_NOTE_FONTS,
  VALID_SEARCH_SORTS,
  VALID_UNTITLED_NAMES,
  parseSettingsObject,
} from "./settings-schema";
export type {
  BaseColorScheme,
  SettingKey,
  SettingDef,
  SettingsFolderIcon,
  SettingsNoteFont,
  SettingsSearchSort,
  SettingsUntitledName,
  AppSettings,
} from "./settings-schema";

// The appearance file's shape and every parser of a workspace's config files
// live in ./workspace-config, which the browser can load as well: the local
// workspace reads and writes the same files there. Re-exported so existing
// importers of this module keep working.
export {
  DEFAULT_APPEARANCE,
  parseAppearance,
  parseSettings,
  resolveThemeSlug,
  type AppAppearance,
} from "./workspace-config";

/** Shape of a `themes/<Name>/manifest.json`. Only `name` is required. */
export type ThemeManifest = {
  name: string;
  version?: string;
  minAppVersion?: string;
  author?: string;
  authorUrl?: string;
  description?: string;
  variants?: string[];
};

/** A CSS theme discovered under `.websidian/themes`. */
export type AppTheme = {
  /**
   * The on-disk directory name lowercased — the `theme-<slug>` class added to
   * `<html>` and the value stored in `localStorage` (`websidian:cssTheme`).
   */
  slug: string;
  /** The on-disk directory name, e.g. `"TokyoNight"`. */
  dir: string;
  /** Display label from the manifest, e.g. `"Tokyo Night"`. */
  label: string;
  manifest: ThemeManifest;
};

/** Everything the loader resolves from `.websidian` in one pass. */
export type AppConfig = {
  settings: AppSettings;
  appearance: AppAppearance;
  keybindings: AppKeybindings;
  themes: AppTheme[];
  /** The default theme's slug, resolved from `appearance.cssTheme`. */
  defaultThemeSlug: string;
};

/** The `theme-<slug>` class a directory name maps to. */
export function themeSlug(dir: string): string {
  return dir.toLowerCase();
}

/**
 * A path inside the app's own config directory, preferring the current name
 * and falling back to the old one when only that is present.
 *
 * Checked per call rather than once at module load: a deployment's files are
 * read at request time here, and a module-level answer would be fixed by
 * whatever the filesystem looked like when the server booted.
 */
function appConfigPath(...segments: string[]): string {
  const current = path.join(process.cwd(), APP_CONFIG_DIR, ...segments);
  if (existsSync(current)) return current;
  const legacy = path.join(process.cwd(), LEGACY_APP_CONFIG_DIR, ...segments);
  return existsSync(legacy) ? legacy : current;
}

/** Parses a theme `manifest.json`. Returns `null` if it has no usable name. */
export function parseManifest(text: string): ThemeManifest | null {
  const obj = parseJson(text);
  if (!obj || typeof obj.name !== "string" || obj.name.length === 0) {
    return null;
  }
  const str = (v: unknown) => (typeof v === "string" ? v : undefined);
  return {
    name: obj.name,
    version: str(obj.version),
    minAppVersion: str(obj.minAppVersion),
    author: str(obj.author),
    authorUrl: str(obj.authorUrl),
    description: str(obj.description),
    variants: Array.isArray(obj.variants)
      ? obj.variants.filter((v): v is string => typeof v === "string")
      : undefined,
  };
}

async function readText(...segments: string[]): Promise<string | null> {
  try {
    return await fs.readFile(appConfigPath(...segments), "utf8");
  } catch {
    return null;
  }
}

/** Reads and validates `.websidian/settings.json`. */
export async function loadSettings(): Promise<AppSettings> {
  const text = await readText("settings.json");
  return text === null ? { ...DEFAULT_SETTINGS } : parseSettings(text);
}

/** Reads and validates `.websidian/appearance.json`. */
export async function loadAppearance(): Promise<AppAppearance> {
  const text = await readText("appearance.json");
  return text === null ? { ...DEFAULT_APPEARANCE } : parseAppearance(text);
}

/** Reads and validates `.websidian/keybindings.json`. */
export async function loadKeybindings(): Promise<AppKeybindings> {
  const text = await readText("keybindings.json");
  return text === null ? { ...DEFAULT_KEYBINDINGS } : parseKeybindings(text);
}

/**
 * Discovers every theme under `.websidian/themes`. A directory without a
 * readable, named `manifest.json` is skipped. The list is sorted by label so
 * the selector order is stable regardless of how the filesystem enumerates
 * directories.
 */
export async function loadThemes(): Promise<AppTheme[]> {
  let names: string[];
  try {
    names = await fs.readdir(appConfigPath("themes"));
  } catch {
    return [];
  }

  const themes: AppTheme[] = [];
  for (const name of names) {
    // Non-directory entries fail the manifest read (ENOTDIR) and are skipped.
    const text = await readText("themes", name, "manifest.json");
    if (text === null) continue;
    const manifest = parseManifest(text);
    if (!manifest) continue;
    themes.push({
      slug: themeSlug(name),
      dir: name,
      label: manifest.name,
      manifest,
    });
  }

  themes.sort((a, b) => a.label.localeCompare(b.label));
  return themes;
}

/**
 * Resolves the configured default theme to a slug. `appearance.cssTheme` is
 * written as a display name, but older configs (or the `localStorage` value)
 * may use the slug directly, so we match case-insensitively against the slug,
 * directory name, and label. Falls back to the first theme, or `"default"`
 * (the built-in look) when none are installed.
 *
 * `"default"` itself names the built-in look and is kept as it is. It is not a
 * directory under themes/, so without this it fell through to the first theme
 * in the list — asking for no theme got you Andromeda.
 */
export function resolveDefaultThemeSlug(
  appearance: AppAppearance,
  themes: AppTheme[],
): string {
  return resolveThemeSlug(appearance.cssTheme, themes);
}

/**
 * What `--background` is with no CSS theme applied — the two values
 * `app/globals.css` gives it.
 */
export const DEFAULT_BACKGROUND = { light: "#ffffff", dark: "#0a0a0a" } as const;

/** The first `--background` declared under `selector`, if any. */
function cssBackground(css: string, selector: string): string | null {
  const open = `${selector} {`;
  for (let at = css.indexOf(open); at !== -1; at = css.indexOf(open, at + 1)) {
    const end = css.indexOf("}", at);
    const block = css.slice(at, end === -1 ? undefined : end);
    const value = /--background:\s*([^;]+);/.exec(block)?.[1];
    if (value) return value.trim();
  }
  return null;
}

/**
 * The background a CSS theme paints, light and dark.
 *
 * Read out of the stylesheet rather than declared in `manifest.json`: every
 * theme already says it once, in the only place that actually decides the
 * colour, and a second copy in the manifest is a copy that can drift. All 41
 * bundled themes write it the same way — `html.theme-<slug>` for light and
 * `html.theme-<slug>.dark` for dark — and anything that does not falls back to
 * the built-in values rather than failing.
 *
 * This is for the one place that cannot ask the browser: the web app manifest,
 * whose colours are baked at install time (`app/manifest.ts`). Everywhere else
 * `<ThemeColorSync>` reads the real computed background instead.
 */
export async function loadThemeBackground(
  dir: string,
): Promise<{ light: string; dark: string }> {
  const css = await readText("themes", dir, "theme.css");
  if (css === null) return { ...DEFAULT_BACKGROUND };
  const selector = `html.theme-${themeSlug(dir)}`;
  return {
    light: cssBackground(css, selector) ?? DEFAULT_BACKGROUND.light,
    dark: cssBackground(css, `${selector}.dark`) ?? DEFAULT_BACKGROUND.dark,
  };
}

/** Loads settings, appearance, keybindings and themes from `.websidian`. */
export async function loadAppConfig(): Promise<AppConfig> {
  const [settings, appearance, keybindings, themes] = await Promise.all([
    loadSettings(),
    loadAppearance(),
    loadKeybindings(),
    loadThemes(),
  ]);
  return {
    settings,
    appearance,
    keybindings,
    themes,
    defaultThemeSlug: resolveDefaultThemeSlug(appearance, themes),
  };
}
