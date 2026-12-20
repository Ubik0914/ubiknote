"use client";

import { useState } from "react";

import { type Locale, type MessageKey, translate } from "@/lib/i18n/locale";
import { saveDraft, type SaveNoteError } from "@/lib/workspace/save-note";
import { noteHref } from "@/lib/workspace/workspace-ref";
import { emitToast, emitToastAfterReload } from "@/components/toast";

/**
 * A repository with no commits in it.
 *
 * GitHub answers a tree read on one with 409 and the words "Git Repository is
 * empty", and that sentence used to be the whole screen: a red box and a link
 * back to Home. It is not an error. It is a workspace somebody made a minute
 * ago and has not put anything in yet, and the only thing missing is the thing
 * this app exists to make — so the screen offers to make it rather than
 * sending the reader away to find another way in.
 *
 * The first note is also the first commit, which is what gives the repository
 * a branch and gives everything downstream a tree to read. That is why this
 * writes rather than simply navigating to the compose page: that page renders
 * inside the same layout, and the layout is what cannot load.
 */
export function EmptyRepo({
  owner,
  repo,
  branch,
  locale,
}: {
  owner: string;
  repo: string;
  /** The repository's default branch — named already, even with no commit on it. */
  branch: string;
  /**
   * Resolved by the layout, not read from the browser here. This screen is
   * outside the shell's provider — the shell is the thing that could not load
   * — and asking `navigator` for it during render answers nothing on the
   * server and Japanese on the client, which is a hydration mismatch in a
   * paragraph of prose.
   */
  locale: Locale;
}) {
  const t = (key: MessageKey) => translate(locale, key);
  const [busy, setBusy] = useState(false);

  const path = `${t("emptyRepo.firstNote")}.md`;

  async function createFirstNote() {
    setBusy(true);
    try {
      try {
        await saveDraft({
          owner,
          repo,
          branch,
          path,
          content: `# ${t("emptyRepo.firstNote")}\n\n`,
          message: t("emptyRepo.commit"),
        });
      } catch (error) {
        if (error instanceof Error) throw error;
        const failed = error as SaveNoteError;
        throw new Error(failed.error ?? `${failed.status}`);
      }
      // A hard load, not a soft one: the layout that failed is the one above
      // this component, and only a fresh request re-runs it against the tree
      // the commit just created.
      emitToastAfterReload("success", `Created "${t("emptyRepo.firstNote")}"`);
      // eslint-disable-next-line @next/next/no-location-assign-relative-destination -- a soft navigation would not re-run the layout that failed
      window.location.href = `${noteHref(owner, repo, path)}?edit=1`;
    } catch (e) {
      setBusy(false);
      // A notice, so a toast (components/toast.tsx), like every other.
      emitToast("error", e instanceof Error ? e.message : String(e));
    }
  }

  return (
    <div className="flex flex-1 flex-col items-center justify-center gap-4 p-8 text-center">
      <div className="flex max-w-md flex-col gap-2">
        <h2 className="text-base font-semibold text-ink-strong">
          {t("emptyRepo.title")}
        </h2>
        <p className="text-sm text-ink-secondary">
          {t("emptyRepo.body")}
        </p>
      </div>
      <button
        type="button"
        disabled={busy}
        onClick={createFirstNote}
        className="rounded-md bg-blue-600 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-60 dark:bg-blue-500 dark:hover:bg-blue-400"
      >
        {busy ? t("emptyRepo.creating") : t("emptyRepo.create")}
      </button>
    </div>
  );
}
