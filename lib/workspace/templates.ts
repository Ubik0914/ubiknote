// Note templates: the Markdown files under `.workspace-md/template/`.
//
// A template is an ordinary note that happens to live in that folder. There is
// no template language and no metadata — starting a note from one copies its
// text into a fresh draft, and that is the whole feature. Anything a template
// could have done by substituting `{{date}}` it can still do by saying so in
// words, and the day that stops being enough is the day to design a syntax,
// not before.
//
// They live beside the workspace's other machinery, under its config directory:
// that is where the workspace's own files already are, and a template is
// furniture rather than one of the notes. The file tree hides dot-directories
// unless "show dot directories" is on, so they stay out of the way of the notes
// they produce while remaining ordinary files you can open and edit. The
// workspace's write policy normally refuses everything under that directory;
// `isProtectedPath` carves out this one folder, so templates can be written
// from inside the app rather than only by pushing to the repository by hand —
// and `settings.json` beside it stays as protected as it was.
//
// One folder, and only one. Templates have lived in two other places over this
// app's short life, and reading all three meant three rules in the write policy
// and a menu that could not say where anything was. The workspace's first open
// after each rename carries them across (lib/axisnote/ensure.ts), so there is
// nothing left for a fallback to catch.
//
// Deliberately importing nothing: `lib/workspace/path.ts` needs the folder name
// for that carve-out, and a leaf module is what keeps that from being a cycle.

import { WORKSPACE_CONFIG_DIR } from "@/lib/workspace/config-dir";

/** Where templates are kept. */
export const TEMPLATE_DIR = `${WORKSPACE_CONFIG_DIR}/template`;

export type TemplateChoice = {
  /** Workspace-relative path of the template file. */
  path: string;
  /** What to show in the menu: the filename without its extension. */
  label: string;
};

/** True for a Markdown file directly inside the template folder. */
export function isTemplatePath(path: string): boolean {
  const prefix = `${TEMPLATE_DIR}/`;
  if (!path.startsWith(prefix)) return false;
  const name = path.slice(prefix.length);
  // Directly inside, not nested: a folder of folders turns the + menu into a
  // file browser, which is a different feature with a different design.
  if (name.includes("/")) return false;
  return name.toLowerCase().endsWith(".md") && name !== ".md";
}

/**
 * The templates among every path in the workspace, in menu order.
 *
 * Sorted by label rather than by path so the menu reads alphabetically to a
 * human, and with a locale-aware comparison so Japanese names sort sensibly
 * instead of by code point.
 */
export function templateChoices(paths: readonly string[]): TemplateChoice[] {
  const seen = new Set<string>();
  const out: TemplateChoice[] = [];
  for (const path of paths) {
    if (!isTemplatePath(path) || seen.has(path)) continue;
    seen.add(path);
    out.push({ path, label: path.slice(TEMPLATE_DIR.length + 1, -".md".length) });
  }
  return out.sort((a, b) => a.label.localeCompare(b.label, "ja"));
}
