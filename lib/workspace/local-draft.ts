import { safeRepoPath } from "@/lib/workspace/path";
import { isTemplatePath } from "@/lib/workspace/templates";
import { typeFromQuery } from "@/lib/workspace/note-types";
import { timestampName } from "@/lib/workspace/untitled-name";

/** What `/local/new` was asked for, read from its query. */
export type LocalDraft = {
  path: string;
  inbox: boolean;
  template: string | undefined;
  /** A kind of note to start with, when there is no template (#892). */
  type: string | null;
};

type Query = Record<string, string | string[] | undefined>;

/**
 * The new local note a `/local/new` query describes. Shared by the page,
 * which reads it on the server, and the offline shell (app/local/offline),
 * which has no server and reads the same query in the browser.
 *
 * Inbox quick-capture (⌘N) drops a timestamped draft that autosaves;
 * otherwise the draft awaits a name. The template is checked against the
 * template folder rather than trusted, so the parameter can only ever read a
 * Markdown file from `.template/`.
 */
export function localDraftFromQuery(query: Query): LocalDraft {
  const one = (key: string) => {
    const v = query[key];
    return typeof v === "string" ? v : undefined;
  };
  const inbox = one("inbox") === "1";
  const folderParam = one("folder");
  const folder = folderParam ? (safeRepoPath(folderParam) ?? "") : "";
  const path = inbox
    ? `${folder || "Inbox"}/${timestampName()}.md`
    : folder
      ? `${folder}/.md`
      : ".md";
  const templateParam = one("template") ? safeRepoPath(one("template")!) : null;
  const template = templateParam && isTemplatePath(templateParam) ? templateParam : undefined;
  return { path, inbox, template, type: typeFromQuery(one("type")) };
}
