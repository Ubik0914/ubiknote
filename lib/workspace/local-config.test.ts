import { beforeEach, describe, expect, it, vi } from "vitest";

// An in-memory store in place of the folder / browser storage.
const files = new Map<string, string>();
vi.mock("@/lib/workspace/local-store", () => ({
  getFile: async (path: string) => files.get(path) ?? null,
  putFile: vi.fn(async (path: string, content: string) => void files.set(path, content)),
}));

import { putFile } from "@/lib/workspace/local-store";
import { DEFAULT_KEYBINDINGS } from "@/lib/axisnote/keybindings";
import { DEFAULT_SETTINGS } from "@/lib/axisnote/settings-schema";
import {
  readLocalWorkspaceConfig,
  writeLocalWorkspaceConfig,
} from "@/lib/workspace/local-config";
import { resolveThemeSlug, workspaceConfigFiles } from "@/lib/axisnote/workspace-config";

// The local workspace's settings were never read from `.axisnote` (only the
// theme name was passed) and never kept anywhere but localStorage, which every
// workspace shares. These hold the two halves of the fix: the app's defaults
// arrive, and what is chosen here is written to the store and read back.

const app = {
  settings: { ...DEFAULT_SETTINGS, noteFont: "serif" as const, searchSort: "name" as const },
  appearance: { cssTheme: "default", baseColorScheme: "dark" as const },
  keybindings: DEFAULT_KEYBINDINGS,
};
const themes = [{ slug: "ember", label: "Ember" }];

beforeEach(() => {
  files.clear();
  vi.mocked(putFile).mockClear();
});

describe("readLocalWorkspaceConfig", () => {
  it("is the app's .axisnote defaults when the workspace has no files", async () => {
    const got = await readLocalWorkspaceConfig(app, themes);
    expect(got.settings.noteFont).toBe("serif");
    expect(got.settings.searchSort).toBe("name");
    expect(got.appearance.baseColorScheme).toBe("dark");
    expect(got.defaultThemeSlug).toBe("default");
  });

  it("takes the workspace's own files over them", async () => {
    files.set(".workspace-md/appearance.json", '{"cssTheme":"Ember","baseColorScheme":"light"}');
    files.set(".workspace-md/settings.json", '{"noteFont":"mono"}');
    const got = await readLocalWorkspaceConfig(app, themes);
    expect(got.defaultThemeSlug).toBe("ember");
    expect(got.appearance.baseColorScheme).toBe("light");
    expect(got.settings.noteFont).toBe("mono");
  });

  it("still finds files in the old config directory", async () => {
    files.set(".websidian/appearance.json", '{"cssTheme":"ember","baseColorScheme":"dark"}');
    expect((await readLocalWorkspaceConfig(app, themes)).defaultThemeSlug).toBe("ember");
  });
});

describe("writeLocalWorkspaceConfig", () => {
  it("writes what a repository would get, and reads back the same", async () => {
    const settings = { noteFont: "rounded", cssTheme: "ember", baseColorScheme: "dark" };
    await writeLocalWorkspaceConfig(settings, DEFAULT_KEYBINDINGS);
    for (const f of workspaceConfigFiles(settings, DEFAULT_KEYBINDINGS)) {
      expect(files.get(f.path)).toBe(f.content);
    }
    const got = await readLocalWorkspaceConfig(app, themes);
    expect(got.settings.noteFont).toBe("rounded");
    expect(got.defaultThemeSlug).toBe("ember");
  });

  it("leaves a file alone when it would not change", async () => {
    const settings = { noteFont: "rounded", cssTheme: "ember", baseColorScheme: "dark" };
    await writeLocalWorkspaceConfig(settings);
    vi.mocked(putFile).mockClear();
    await writeLocalWorkspaceConfig(settings);
    expect(putFile).not.toHaveBeenCalled();
  });

  it("does not write shortcuts nobody sent", async () => {
    await writeLocalWorkspaceConfig({ noteFont: "serif" });
    expect(files.has(".workspace-md/keybindings.json")).toBe(false);
  });
});

describe("resolveThemeSlug", () => {
  it("matches a theme by slug or label, keeps the built-in look, falls back to the first", () => {
    expect(resolveThemeSlug("Ember", themes)).toBe("ember");
    expect(resolveThemeSlug("default", themes)).toBe("default");
    expect(resolveThemeSlug("nope", themes)).toBe("ember");
    expect(resolveThemeSlug("nope", [])).toBe("default");
  });

  it("carries a renamed theme's old name over to its new one", () => {
    const renamed = [
      { slug: "andromeda", label: "Andromeda" },
      { slug: "ember", label: "Ember" },
      { slug: "harbordusk", label: "Harbor Dusk" },
    ];
    // Without the rename map these would fall back to the first theme.
    expect(resolveThemeSlug("Raycast", renamed)).toBe("ember");
    expect(resolveThemeSlug("raycast", renamed)).toBe("ember");
    expect(resolveThemeSlug("GitHub Dimmed", renamed)).toBe("harbordusk");
    expect(resolveThemeSlug("githubdimmed", renamed)).toBe("harbordusk");
  });
});
