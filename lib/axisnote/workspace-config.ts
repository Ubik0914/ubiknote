// What a workspace's own config files mean, in a module both sides can load.
//
// A GitHub workspace's `.workspace-md/{settings,appearance,keybindings}.json`
// are read on the server (workspace-settings.ts) and written by an API route.
// A local workspace keeps the same three files in its own store — a folder on
// disk or this browser's storage — and the browser is the only thing that can
// reach them. Two readers and two writers of one format is how they drift, so
// the parsing, the resolving and the file contents all live here, outside
// `server-only` config.ts, and both sides call it.

import { parseSettingsObject, type BaseColorScheme, type AppSettings } from "./settings-schema";
import { parseKeybindings, type AppKeybindings } from "./keybindings";
import { configPath } from "@/lib/workspace/config-dir";

/** `appearance.json` — the versioned appearance defaults. */
export type AppAppearance = {
  /**
   * Default CSS theme, written as the theme's display name (e.g. `"Kanagawa"`).
   * Use {@link resolveThemeSlug} to turn it into the `theme-<slug>` class the
   * UI applies.
   */
  cssTheme: string;
  baseColorScheme: BaseColorScheme;
};

export const DEFAULT_APPEARANCE: AppAppearance = {
  cssTheme: "Kanagawa",
  baseColorScheme: "auto",
};

export function parseJson(text: string): Record<string, unknown> | null {
  try {
    const value: unknown = JSON.parse(text);
    if (typeof value !== "object" || value === null || Array.isArray(value)) {
      return null;
    }
    return value as Record<string, unknown>;
  } catch {
    return null;
  }
}

/**
 * Parses `settings.json`. An empty, missing, or malformed file yields the
 * defaults; only keys with a value of the expected type are taken from the
 * document. The per-key rules live in the schema.
 */
export function parseSettings(text: string): AppSettings {
  return parseSettingsObject(parseJson(text) ?? {});
}

/** Parses `appearance.json`, falling back to {@link DEFAULT_APPEARANCE}. */
export function parseAppearance(text: string): AppAppearance {
  const obj = parseJson(text);
  if (!obj) return { ...DEFAULT_APPEARANCE };
  const scheme = obj.baseColorScheme;
  return {
    cssTheme:
      typeof obj.cssTheme === "string" && obj.cssTheme.length > 0
        ? obj.cssTheme
        : DEFAULT_APPEARANCE.cssTheme,
    baseColorScheme:
      scheme === "auto" || scheme === "light" || scheme === "dark"
        ? scheme
        : DEFAULT_APPEARANCE.baseColorScheme,
  };
}

/**
 * Bundled themes that were renamed, old slug → new slug. They used to be
 * named after companies and their products; the colours are unchanged, only
 * the names are the app's own now. A workspace's `appearance.json` or this
 * browser's `localStorage` may still hold an old name (as a slug or as the
 * label, which lowercases to the same thing), and this is what carries it
 * over to the new one instead of falling back to the first theme.
 */
export const RENAMED_THEMES: Readonly<Record<string, string>> = {
  github: "harbor",
  githubdimmed: "harbordusk",
  "github dimmed": "harbordusk",
  vercel: "graphite",
  claude: "terracotta",
  raycast: "ember",
  visualstudio: "workbench",
  "visual studio": "workbench",
  darcula: "charcoal",
  materialtheme: "slate",
  "material theme": "slate",
  monokaipro: "spectrum",
  "monokai pro": "spectrum",
};

/** Enough of a theme to find it by name: what both sides of the app hold. */
export type ThemeRef = { slug: string; label: string; dir?: string };

/**
 * Resolves an `appearance.cssTheme` to a theme slug. It is written as a
 * display name, but older configs (or the `localStorage` value) may use the
 * slug directly, so this matches case-insensitively against the slug,
 * directory name and label. `"default"` names the built-in look and is kept
 * as it is; anything unknown falls back to the first theme, or `"default"`
 * when none are installed.
 */
export function resolveThemeSlug(cssTheme: string, themes: readonly ThemeRef[]): string {
  const lower = cssTheme.toLowerCase();
  const wanted = RENAMED_THEMES[lower] ?? lower;
  if (wanted === "default") return "default";
  // A vault's own theme (lib/workspace/custom-theme.ts): not in the bundled
  // list, which is all the server knows, so it is kept as written rather than
  // swapped for the first bundled theme. The browser finds it in the vault.
  if (/^custom-[a-z0-9-]+$/.test(wanted)) return wanted;
  const match = themes.find(
    (t) =>
      t.slug === wanted ||
      t.dir?.toLowerCase() === wanted ||
      t.label.toLowerCase() === wanted,
  );
  return match?.slug ?? themes[0]?.slug ?? "default";
}

/** A workspace's config, resolved: what the shell is handed as its defaults. */
export type ResolvedWorkspaceConfig = {
  settings: AppSettings;
  appearance: AppAppearance;
  keybindings: AppKeybindings;
  defaultThemeSlug: string;
};

/**
 * A workspace's three config files, each `null` when it has none, laid over
 * the app's own defaults (`.axisnote/`). A file the workspace has wins whole;
 * a file it lacks is the app's.
 */
export function resolveWorkspaceConfig(
  files: { settings: string | null; appearance: string | null; keybindings: string | null },
  app: { settings: AppSettings; appearance: AppAppearance; keybindings: AppKeybindings },
  themes: readonly ThemeRef[],
): ResolvedWorkspaceConfig {
  const settings = files.settings !== null ? parseSettings(files.settings) : { ...app.settings };
  const appearance =
    files.appearance !== null ? parseAppearance(files.appearance) : { ...app.appearance };
  const keybindings =
    files.keybindings !== null
      ? parseKeybindings(files.keybindings, app.keybindings)
      : { ...app.keybindings };
  return {
    settings,
    appearance,
    keybindings,
    defaultThemeSlug: resolveThemeSlug(appearance.cssTheme, themes),
  };
}

/**
 * The files a settings save writes, from the values the settings dialog
 * sends: `settings.json` and `appearance.json` always, `keybindings.json` only
 * when a map is sent — so a caller that does not know about shortcuts cannot
 * clobber a hand-edited file. Every value is validated here; nothing sent is
 * trusted.
 */
export function workspaceConfigFiles(
  settings: Record<string, unknown>,
  keybindings?: unknown,
): { path: string; content: string }[] {
  const parsedSettings = parseSettingsObject(settings);
  const parsedAppearance = parseAppearance(
    JSON.stringify({ cssTheme: settings.cssTheme, baseColorScheme: settings.baseColorScheme }),
  );
  const files = [
    { path: configPath("settings.json"), content: `${JSON.stringify(parsedSettings, null, 2)}\n` },
    {
      path: configPath("appearance.json"),
      content: `${JSON.stringify(parsedAppearance, null, 2)}\n`,
    },
  ];
  if (keybindings && typeof keybindings === "object") {
    files.push({
      path: configPath("keybindings.json"),
      content: `${JSON.stringify(parseKeybindings(JSON.stringify(keybindings)), null, 2)}\n`,
    });
  }
  return files;
}
