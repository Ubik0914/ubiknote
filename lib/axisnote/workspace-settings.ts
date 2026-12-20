import "server-only";

import { getFileContent } from "@/lib/github/file";
import { configPathCandidates } from "@/lib/workspace/config-dir";
import {
  DEFAULT_APPEARANCE,
  DEFAULT_SETTINGS,
  type AppAppearance,
  type AppSettings,
  type AppTheme,
} from "./config";
import type { AppKeybindings } from "./keybindings";
import { resolveWorkspaceConfig } from "./workspace-config";

export type WorkspaceAppSettings = {
  settings: AppSettings;
  appearance: AppAppearance;
  keybindings: AppKeybindings;
  defaultThemeSlug: string;
};

/** The first of a file's candidate paths that reads, or null. */
async function readConfig(
  token: string,
  owner: string,
  repo: string,
  ref: string,
  file: string,
): Promise<string | null> {
  for (const path of configPathCandidates(file)) {
    try {
      return await getFileContent(token, owner, repo, path, ref);
    } catch {
      // Missing here; try where it used to live.
    }
  }
  return null;
}

/**
 * Reads `settings.json`, `appearance.json` and `keybindings.json` from the
 * workspace's config directory on GitHub and returns merged settings. Falls
 * back to the supplied app defaults for any file that is missing or malformed,
 * and to the directory's old name for a workspace not yet moved across.
 */
export async function loadWorkspaceAppSettings(
  token: string,
  owner: string,
  repo: string,
  ref: string,
  themes: AppTheme[],
  appDefaults: {
    settings: AppSettings;
    appearance: AppAppearance;
    keybindings: AppKeybindings;
  },
): Promise<WorkspaceAppSettings> {
  const [settingsText, appearanceText, keybindingsText] = await Promise.all([
    readConfig(token, owner, repo, ref, "settings.json"),
    readConfig(token, owner, repo, ref, "appearance.json"),
    readConfig(token, owner, repo, ref, "keybindings.json"),
  ]);

  // Laid over the app's defaults the same way the local workspace lays its
  // own files over them (lib/axisnote/workspace-config.ts).
  return resolveWorkspaceConfig(
    { settings: settingsText, appearance: appearanceText, keybindings: keybindingsText },
    appDefaults,
    themes,
  );
}

export { DEFAULT_SETTINGS, DEFAULT_APPEARANCE };
