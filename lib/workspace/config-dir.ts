// Where a workspace keeps its own configuration: `.workspace-md/`, at the root
// of the vault, on every backend and in every deployment.
//
// It used to be `.websidian/`, named after this app. That was the wrong name
// for a folder that sits in somebody's notes repository: a vault is opened by
// more than one thing over its life, and a directory called after whichever
// editor made it reads as that editor's leftovers the moment another one comes
// along. `.workspace-md` says what is inside — configuration for a workspace of
// Markdown — rather than who wrote it.
//
// The old directory is still read, file by file, so a workspace that has one
// keeps working the moment it is opened; `ensureWorkspaceConfig` then moves it
// across in a single commit, which is the only time anything is renamed.
//
// Deliberately importing nothing: `lib/workspace/path.ts` needs these names for
// its write-policy carve-out, and a leaf module is what keeps that from being a
// cycle (same reason `templates.ts` is one).

/** The workspace's config directory. */
export const WORKSPACE_CONFIG_DIR = ".workspace-md";

/**
 * Where background wallpapers are kept.
 *
 * Named here rather than beside the rest of the background code because
 * `lib/workspace/path.ts` needs it for its write-policy carve-out, and this
 * module imports nothing — the same reason the config directory itself is
 * named here.
 */
export const WALLPAPER_DIR = `${WORKSPACE_CONFIG_DIR}/wallpaper`;

/** Where font files added in Settings → Text are kept (lib/workspace/workspace-fonts.ts). */
export const FONTS_DIR = `${WORKSPACE_CONFIG_DIR}/fonts`;

/**
 * The workspace's protocols, one Markdown file each (lib/protocols/model.ts).
 * Deliberately left inside the write-protected config directory: only the
 * protocol service writes here, after checking what it writes, so a note
 * editor or a generic file tool cannot change a protocol around it.
 */
export const PROTOCOLS_DIR = `${WORKSPACE_CONFIG_DIR}/protocols`;

/** What it was called before, still read and still moved from. */
export const LEGACY_WORKSPACE_CONFIG_DIR = ".websidian";

/**
 * A file that says "this `.websidian/` is not a vault's — leave it alone".
 *
 * The app used to keep its *own* config directory under this same name, in its
 * own repository: the bundled CSS themes and the defaults a deployment ships
 * with. Nothing in a tree told the two apart, so opening the app's repository
 * as a workspace once moved the app's themes into `.workspace-md` and broke the
 * build — the move cannot see that it is standing in the house it was built in.
 *
 * So the house carried a sign. The app's directory is `.axisnote/` now
 * (`lib/axisnote/config.ts`, `APP_CONFIG_DIR`) and two different names cannot
 * be confused, so this repository no longer ships the sign.
 *
 * It is still read, and the check below still runs, for the trees that have not
 * caught up: a checkout or a self-hosted deployment from before the rename has
 * a `.websidian/` with this file in it, and opening *that* as a workspace would
 * hit the same hazard. Deleting the check would re-open it for exactly the
 * people the fallback in `APP_CONFIG_DIR`'s loader exists to keep working.
 */
export const APP_CONFIG_MARKER = `${LEGACY_WORKSPACE_CONFIG_DIR}/.app-owned`;

/** True when this tree's `.websidian/` belongs to the app, not to a vault. */
export function isAppOwnedConfigDir(paths: Iterable<string>): boolean {
  for (const path of paths) if (path === APP_CONFIG_MARKER) return true;
  return false;
}

/** A file inside the config directory, e.g. `settings.json`. */
export function configPath(file: string): string {
  return `${WORKSPACE_CONFIG_DIR}/${file}`;
}

/**
 * Where to look for a config file, best first. A workspace that has not been
 * moved across yet answers from the second one, which is what keeps opening it
 * from losing its settings for the one render before the move lands.
 */
export function configPathCandidates(file: string): string[] {
  return [configPath(file), `${LEGACY_WORKSPACE_CONFIG_DIR}/${file}`];
}

/** True for anything inside either config directory. */
export function inConfigDir(path: string): boolean {
  return (
    path === WORKSPACE_CONFIG_DIR ||
    path.startsWith(`${WORKSPACE_CONFIG_DIR}/`) ||
    path === LEGACY_WORKSPACE_CONFIG_DIR ||
    path.startsWith(`${LEGACY_WORKSPACE_CONFIG_DIR}/`)
  );
}
