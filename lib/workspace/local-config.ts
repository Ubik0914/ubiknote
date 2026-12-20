// The local workspace's own settings files.
//
// A GitHub workspace keeps `.workspace-md/{settings,appearance,keybindings}.json`
// in its repository; the local workspace keeps the same three in its own store
// — the linked folder, or this browser's storage. Before this it kept them
// nowhere. Its settings lived only in localStorage, under the same keys every
// workspace shares, so opening a GitHub workspace overwrote them with that
// workspace's values, and coming back put the app's defaults back instead of
// what had been chosen here. And the app's defaults it fell back to were not
// even the `.axisnote` ones, which only the theme name was passed through for.
//
// Read by the browser because only the browser can reach the store; the
// format, the parsing and the layering over `.axisnote` are shared with the
// server through lib/axisnote/workspace-config.ts.

import {
  resolveWorkspaceConfig,
  workspaceConfigFiles,
  type ResolvedWorkspaceConfig,
  type ThemeRef,
  type AppAppearance,
} from "@/lib/axisnote/workspace-config";
import type { AppKeybindings } from "@/lib/axisnote/keybindings";
import type { AppSettings } from "@/lib/axisnote/settings-schema";
import { configPathCandidates } from "@/lib/workspace/config-dir";
import { getFile, putFile } from "@/lib/workspace/local-store";

/** The app's own defaults (`.axisnote/`), as the server read them. */
export type AppConfigDefaults = {
  settings: AppSettings;
  appearance: AppAppearance;
  keybindings: AppKeybindings;
};

/** The first of a config file's places that has it, or null. */
async function readConfig(file: string): Promise<string | null> {
  for (const path of configPathCandidates(file)) {
    try {
      const text = await getFile(path);
      if (text !== null) return text;
    } catch {
      // Unreadable here (a folder whose permission lapsed): try the next.
    }
  }
  return null;
}

/** The local workspace's config, laid over the app's defaults. */
export async function readLocalWorkspaceConfig(
  app: AppConfigDefaults,
  themes: readonly ThemeRef[],
): Promise<ResolvedWorkspaceConfig> {
  const [settings, appearance, keybindings] = await Promise.all([
    readConfig("settings.json"),
    readConfig("appearance.json"),
    readConfig("keybindings.json"),
  ]);
  return resolveWorkspaceConfig({ settings, appearance, keybindings }, app, themes);
}

/**
 * Save the settings dialog's values into the local store, the same files a
 * GitHub workspace commits. A file whose content would not change is left
 * alone, so an untouched save does not rewrite the folder's files.
 */
export async function writeLocalWorkspaceConfig(
  settings: Record<string, unknown>,
  keybindings?: unknown,
): Promise<void> {
  for (const file of workspaceConfigFiles(settings, keybindings)) {
    if ((await getFile(file.path).catch(() => null)) === file.content) continue;
    await putFile(file.path, file.content);
  }
}
