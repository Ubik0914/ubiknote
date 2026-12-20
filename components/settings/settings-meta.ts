import type { KeybindingActionId } from "@/lib/axisnote/keybindings";

// Types the workspace shell and its settings dialog share (#168).

export type SaveState = "idle" | "saving" | "saved" | "error";

// The settings dialog's categories. A nav rail beside the settings from md up;
// on a phone, a list you drill into — see the dialog near the end of the tree.
//
// One subject each, named for it. "Files" used to hold twenty-odd settings
// with nothing in common but living somewhere near a file — autosave, the
// sort order, five folders, templates, the daily note, sharing, the GitLab
// copy — so finding one meant reading all of them.
export type SettingsCategory =
  | "general"
  | "appearance"
  | "font"
  | "editing"
  | "notes"
  | "folders"
  | "files"
  | "sharing"
  | "home"
  | "properties"
  | "shortcuts"
  | "beta"
  | "plugins"
  | "help";


/** The signed-in person, as the shell shows them. */
export type User = {
  name?: string | null;
  image?: string | null;
  githubLogin?: string | null;
};

// Shortcuts that belong to beta features, left out of the list with beta off.
export const BETA_SHORTCUTS: KeybindingActionId[] = ["daily-note"];
export const NO_HIDDEN_SHORTCUTS: KeybindingActionId[] = [];

// Left on the zinc ramp for now (#473): the Sign out row adds red to this,
// and under the ramp's ordering zinc has always won, so the row draws grey.
// Moving it to a role colour would let the red through — a visible change,
// for a later slice to decide on purpose.
export const settingsActionClass =
  "flex w-full items-center gap-3 px-2.5 py-3.5 text-left text-sm text-ink-muted transition focus:bg-fill focus:outline-none md:gap-2 md:rounded-md md:py-1.5 md:text-xs md:leading-tight md:hover:bg-white/60 md:hover:text-zinc-700 md:dark:hover:bg-zinc-800/60 md:dark:hover:text-zinc-300 [&_svg]:h-3.5 [&_svg]:w-3.5";


// The build stamp shown at the foot of the settings rail — this app's "build
// number", and the thing you tap. Baked in at build time (see `env` in
// next.config.ts); the docs footer shows the same values.
export const COMMIT_SHA = process.env.NEXT_PUBLIC_COMMIT_SHA ?? "";
export const BUILD_TIME = process.env.NEXT_PUBLIC_BUILD_TIME ?? "";
export const APP_VERSION = process.env.NEXT_PUBLIC_APP_VERSION ?? "";

/**
 * The release and the build: "v0.9.0 · 1a2b3c4". The version says which
 * release this is (docs/changelog.md); the commit, or a local build's time,
 * tells two deploys of it apart.
 */
export function buildLabel(): string {
  let build: string;
  if (COMMIT_SHA) build = COMMIT_SHA.slice(0, 7);
  else {
    // A local build has no commit; the timestamp still distinguishes one from
    // the next, which is all this part has to do.
    const t = Date.parse(BUILD_TIME);
    build = Number.isNaN(t) ? "dev" : `dev.${Math.floor(t / 1000).toString(36)}`;
  }
  return APP_VERSION ? `v${APP_VERSION} · ${build}` : build;
}
