/**
 * What a note's save says in the git log.
 *
 * `Create <path>` / `Update <path>` was fixed, and for a repository somebody
 * reads as a record of their own work that is a choice made for them. A vault
 * owner who runs `git log` on their notes may want a prefix their other tools
 * recognise, the day in the subject, or just the note's name without the
 * folders in front of it.
 *
 * The syntax is the one the workspace already has — `{{…}}`, from
 * `template-vars.ts` — so `{{date:YYYY-MM-DD}}` works here for the same reason
 * it works in a template, and nothing new had to be invented or explained.
 * Three names are added on top, because only a save knows them:
 *
 *   {{action}}   Create or Update
 *   {{path}}     日次/2026/2026-10-19.md
 *   {{name}}     2026-10-19
 *
 * An unknown name is left exactly as written, which is `template-vars`' own
 * rule: a format with a mistake in it shows the mistake rather than committing
 * under a message with a hole where someone meant something.
 *
 * This covers a note being written. Moving, deleting and archiving keep their
 * own messages — "Move A → B" says something this format cannot, and
 * flattening it to "Update B" would lose the half that matters.
 */

import { expandTemplate } from "./template-vars";

/** What `Create <path>` / `Update <path>` was, as a format. */
export const DEFAULT_COMMIT_MESSAGE = "{{action}} {{path}}";

export type CommitAction = "Create" | "Update";

/** The `{{action}}`, `{{path}}` and `{{name}}` placeholders. Case-insensitive. */
const OWN_RE = /\{\{\s*(action|path|name)\s*\}\}/gi;

/** The note's filename without its extension — `{{name}}`. */
function baseName(path: string): string {
  const file = path.slice(path.lastIndexOf("/") + 1);
  return file.toLowerCase().endsWith(".md") ? file.slice(0, -3) : file;
}

/** The folder the note is in, for `{{folder}}`. Empty at the root. */
function folderOf(path: string): string {
  const cut = path.lastIndexOf("/");
  return cut === -1 ? "" : path.slice(0, cut);
}

/**
 * The commit message for one note write.
 *
 * A format that expands to nothing falls back to the default rather than
 * committing with an empty subject, which git allows and nobody wants.
 */
export function commitMessage(
  format: string,
  { action, path, now = new Date() }: { action: CommitAction; path: string; now?: Date },
): string {
  const chosen = format.trim() || DEFAULT_COMMIT_MESSAGE;
  const withOwn = chosen.replace(OWN_RE, (_whole, name: string) => {
    switch (name.toLowerCase()) {
      case "action":
        return action;
      case "path":
        return path;
      default:
        return baseName(path);
    }
  });
  // Dates, times and {{folder}} are the workspace's existing vocabulary.
  const expanded = expandTemplate(withOwn, { now, folder: folderOf(path) }).trim();
  if (expanded) return expanded;
  return commitMessage(DEFAULT_COMMIT_MESSAGE, { action, path, now });
}
