"use client";

import { redirectToLoginExpired } from "@/lib/auth/callback-url";
import { getFile, putFile } from "@/lib/workspace/local-store";
import {
  customThemePaths,
  customThemeSlug,
  generateManifest,
  generateThemeCss,
  paletteForEditing,
  parseThemeCss,
  type ThemePalette,
  type ThemeVariables,
} from "@/lib/workspace/custom-theme";
import { isLocalWorkspace } from "@/lib/workspace/workspace-ref";

/** A custom theme as read back: what to apply, and what to edit. */
export type LoadedCustomTheme = {
  name: string;
  slug: string;
  variables: ThemeVariables;
  palette: ThemePalette;
};

/**
 * Read a custom theme, from GitHub or the local store. Null when it is not
 * there (or could not be read): a missing theme simply is not applied.
 */
export async function loadCustomTheme(
  owner: string,
  repo: string,
  ref: string,
  name: string,
): Promise<LoadedCustomTheme | null> {
  if (isLocalWorkspace(owner, repo)) {
    const paths = customThemePaths(name);
    const [css, manifest] = await Promise.all([getFile(paths.css), getFile(paths.manifest)]);
    if (css === null) return null;
    const slug = customThemeSlug(name);
    const variables = parseThemeCss(css, slug);
    return { name, slug, variables, palette: paletteForEditing(manifest, variables) };
  }
  const url =
    `/api/github/workspace-theme?owner=${encodeURIComponent(owner)}` +
    `&repo=${encodeURIComponent(repo)}` +
    `&ref=${encodeURIComponent(ref)}` +
    `&name=${encodeURIComponent(name)}`;
  const res = await fetch(url);
  if (!res.ok) return null;
  return (await res.json()) as LoadedCustomTheme;
}

/** Write a custom theme's two files. Throws with a message to show on failure. */
export async function saveCustomTheme(
  owner: string,
  repo: string,
  ref: string,
  name: string,
  palette: ThemePalette,
): Promise<void> {
  if (isLocalWorkspace(owner, repo)) {
    const paths = customThemePaths(name);
    await putFile(paths.css, generateThemeCss(name, palette));
    await putFile(paths.manifest, generateManifest(name, palette));
    return;
  }
  const res = await fetch("/api/github/workspace-theme", {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ owner, repo, branch: ref, name, palette }),
  });
  if (res.status === 401) {
    redirectToLoginExpired();
    throw new Error("Session expired");
  }
  if (!res.ok) {
    const body = (await res.json().catch(() => ({}))) as { error?: string };
    throw new Error(body.error ?? `Save failed (${res.status})`);
  }
}
