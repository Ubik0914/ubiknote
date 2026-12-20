"use client";

import { emitToast } from "@/components/toast";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";

import { useRelativeTime } from "@/components/use-relative-time";
import { useT } from "@/components/i18n";
import { ExitWorkspaceLink } from "@/components/exit-workspace-link";
import { FolderIcon } from "@/components/file-tree-icons";
import {
  ChevronRightIcon,
  CloseIcon,
  GitHubIcon,
  LocalWorkspaceIcon,
} from "@/components/workspace-icons";
import {
  chooseBrowserStorage,
  connectFolder,
  forgetRememberedFolder,
  isFolderPickerSupported,
  openRememberedFolder,
  type LocalBackendInfo,
} from "@/lib/workspace/local-store";

/**
 * Asked once, before the local workspace opens: where should these notes live?
 *
 * It used to not ask. Opening /local put you straight into IndexedDB, so notes
 * you thought you were keeping lived in browser storage — invisible to every
 * other program on the machine, and gone with the site data. That is a real
 * choice and it was being made for you, silently, by the first click.
 *
 * A folder on disk is offered first because it is the one that behaves the way
 * "local" reads: the notes are files, in a place you picked, that you can back
 * up and open in anything. Browser storage stays available, but as an answer
 * rather than a default. Whichever is chosen is remembered, so this appears
 * once, not on every visit.
 *
 * And every folder this browser has opened is listed above both, newest first.
 * The alternative is the OS folder dialog every time you want your other
 * vault, which is a lot of clicks to say something the browser already knows.
 *
 * Laid out as two plainly different things: the folders you already have, as
 * a compact list of names (one click each, the last one marked), and the two
 * ways to start somewhere new, as a pair of cards side by side. They used to
 * be one stack of equal cards, each repeating the same sentence under a
 * different name, which made the screen read as six choices when it is
 * "go back" or "start".
 *
 * Not a modal: there is nothing behind it to dismiss it onto. Until this is
 * answered the workspace has no store to read, so it is the page.
 *
 * Which is why it carries its own way out. Standing in for the whole shell
 * means standing in for the sidebar too, and the sidebar is where the switch
 * to the GitHub workspace lives — without these last two links, someone whose
 * last workspace was the local one lands here from "/" with no sidebar, no
 * account menu, and nothing to click. That is a room with no doors, and it is
 * what this screen shipped as.
 */
export function LocalStoragePicker({ backend }: { backend: LocalBackendInfo }) {
  const t = useT();
  const relative = useRelativeTime();
  const [busy, setBusy] = useState(false);
  const supported = isFolderPickerSupported();
  // The clock, for "opened 2 days ago" — read after mounting, not in render.
  const [now, setNow] = useState<number | null>(null);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- the client's clock
    setNow(Date.now());
  }, []);

  const openFolder = useCallback(async () => {
    setBusy(true);
    try {
      await connectFolder();
    } catch (err) {
      // Closing the OS picker without choosing isn't an error — just nothing.
      if (!(err instanceof DOMException && err.name === "AbortError")) {
        emitToast("error", err instanceof Error ? err.message : t("local.pick.failed"));
      }
    } finally {
      setBusy(false);
    }
  }, [t]);

  const resume = useCallback(
    async (id: string) => {
      setBusy(true);
      try {
        const ok = await openRememberedFolder(id);
        if (!ok) emitToast("error", t("local.pick.reconnectFailed"));
      } catch {
        emitToast("error", t("local.pick.reconnectFailed"));
      } finally {
        setBusy(false);
      }
    },
    [t],
  );

  const hasRecent = backend.folders.length > 0;
  const eyebrow = "mb-2 px-1 text-[11px] font-semibold uppercase tracking-wider text-ink-faint";

  return (
    <div className="flex min-h-0 flex-1 overflow-y-auto">
      <div className="m-auto w-full max-w-xl px-5 py-10 sm:py-14">
        <header className="mb-8">
          <span className="mb-4 flex h-10 w-10 items-center justify-center rounded-xl border border-line-subtle bg-fill-soft text-ink-muted [&_svg]:h-5 [&_svg]:w-5">
            <LocalWorkspaceIcon />
          </span>
          <h1 className="text-xl font-semibold tracking-tight text-ink-strong [text-wrap:balance]">
            {t("local.pick.title")}
          </h1>
        </header>

        {/* Every folder this browser has opened, most recent first — above
            the ways to start, since coming back to notes you already have is
            the likeliest reason to be on this screen. A folder whose
            permission grant has lapsed is in here on the same footing as the
            rest: Chromium only re-grants from a real click, and this is that
            click. */}
        {hasRecent && (
          <section className="mb-8" aria-labelledby="local-pick-recent">
            <h2 id="local-pick-recent" className={eyebrow}>
              {t("local.pick.recent")}
            </h2>
            <ul className="overflow-hidden rounded-xl border border-line-subtle bg-fill-soft/40">
              {backend.folders.map((folder, i) => (
                <li
                  key={folder.id}
                  className="relative flex items-center border-t border-line-subtle first:border-t-0"
                >
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void resume(folder.id)}
                    aria-label={t("local.pick.resume", { name: folder.name })}
                    className="group flex min-w-0 flex-1 items-center gap-3 py-3 pl-4 pr-12 text-left outline-none transition-colors hover:bg-fill-soft focus-visible:bg-fill-soft disabled:opacity-50"
                  >
                    <span
                      className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg [&_svg]:h-4 [&_svg]:w-4 ${
                        i === 0
                          ? "bg-blue-500/10 text-blue-600 dark:bg-blue-400/15 dark:text-blue-300"
                          : "bg-fill text-ink-muted"
                      }`}
                    >
                      <FolderIcon />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="flex min-w-0 items-center gap-2">
                        <span className="truncate text-sm font-medium text-ink-strong">{folder.name}</span>
                        {i === 0 && (
                          <span className="shrink-0 rounded-full bg-blue-500/10 px-1.5 py-px text-[10px] font-medium text-blue-700 dark:bg-blue-400/15 dark:text-blue-200">
                            {t("local.pick.lastUsed")}
                          </span>
                        )}
                      </span>
                      {now !== null && folder.lastOpenedAt > 0 && (
                        <span className="mt-0.5 block text-xs tabular-nums text-ink-faint">
                          {t("local.pick.opened", { when: relative(folder.lastOpenedAt, now) })}
                        </span>
                      )}
                    </span>
                    <span className="shrink-0 text-ink-faint transition-transform group-hover:translate-x-0.5 [&_svg]:h-4 [&_svg]:w-4">
                      <ChevronRightIcon />
                    </span>
                  </button>
                  {/* A sibling of the row, not a child: a button inside a
                      button is invalid. Dim rather than hidden-until-hover,
                      since a phone has no hover to reveal it with. The list
                      has to be prunable, or a folder opened once by mistake
                      sits here for good; nothing on disk is touched. */}
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void forgetRememberedFolder(folder.id)}
                    aria-label={t("local.pick.forget", { name: folder.name })}
                    className="absolute right-2 flex h-8 w-8 items-center justify-center rounded-md text-ink-faint outline-none transition-colors hover:bg-fill hover:text-ink-soft focus-visible:ring-2 focus-visible:ring-blue-500/60 [&_svg]:h-3.5 [&_svg]:w-3.5"
                  >
                    <CloseIcon />
                  </button>
                </li>
              ))}
            </ul>
          </section>
        )}

        <section aria-labelledby={hasRecent ? "local-pick-start" : undefined}>
          {hasRecent && (
            <h2 id="local-pick-start" className={eyebrow}>
              {t("local.pick.start")}
            </h2>
          )}
          <div className="grid gap-3 sm:grid-cols-2">
            <Option
              icon={<FolderIcon />}
              title={hasRecent ? t("local.pick.folder.another") : t("local.pick.folder")}
              description={
                supported ? t("local.pick.folder.description") : t("local.pick.folder.unsupported")
              }
              badge={supported ? t("local.pick.recommended") : undefined}
              primary={!hasRecent && supported}
              disabled={busy || !supported}
              onClick={openFolder}
            />
            <Option
              icon={<LocalWorkspaceIcon />}
              title={t("local.pick.browser")}
              description={t("local.pick.browser.description")}
              primary={!supported}
              disabled={busy}
              onClick={() => chooseBrowserStorage()}
            />
          </div>
          {!supported && (
            <p className="mt-3 px-1 text-xs text-ink-muted">
              <Link
                href="/docs/limits#対応ブラウザ"
                className="underline underline-offset-2 hover:text-ink-label"
              >
                {t("local.pick.whyUnsupported")}
              </Link>
            </p>
          )}
        </section>

        <p className="mt-6 px-1 text-xs text-ink-faint">{t("local.pick.changeLater")}</p>

        <div className="mt-6 flex flex-wrap items-center gap-x-5 gap-y-2 border-t border-line-subtle px-1 pt-4 text-xs">
          {/* Clears the saved workspace on the way, or "/" would read it and
              send us straight back here. Standing in for the whole shell
              means standing in for the sidebar too, where the switch to the
              GitHub workspace lives — without this, someone whose last
              workspace was the local one lands here with nothing to click. */}
          <ExitWorkspaceLink
            href="/"
            className="flex items-center gap-1.5 text-ink-secondary hover:text-ink [&_svg]:h-3.5 [&_svg]:w-3.5"
          >
            <GitHubIcon />
            {t("shell.toGitHubWorkspace")}
          </ExitWorkspaceLink>
          <Link href="/docs" className="text-ink-muted hover:text-ink-soft">
            {t("local.pick.docs")}
          </Link>
        </div>
      </div>
    </div>
  );
}

/** One way to start: a card with its icon, name, a line on what it means. */
function Option({
  icon,
  title,
  description,
  badge,
  primary = false,
  disabled = false,
  onClick,
}: {
  icon: React.ReactNode;
  title: string;
  description: string;
  badge?: string;
  primary?: boolean;
  disabled?: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={onClick}
      className={`relative flex h-full w-full flex-col items-start gap-3 rounded-xl border p-4 text-left outline-none transition-[background-color,border-color,box-shadow] focus-visible:ring-2 focus-visible:ring-blue-500/60 disabled:cursor-not-allowed disabled:opacity-50 ${
        primary
          ? "border-blue-500/50 bg-blue-500/[0.05] shadow-[0_0_0_3px_rgb(59_130_246/0.08)] hover:bg-blue-500/[0.09] dark:border-blue-400/45 dark:bg-blue-400/[0.07] dark:hover:bg-blue-400/[0.11]"
          : "border-line-subtle bg-fill-soft/40 hover:border-line hover:bg-fill-soft"
      }`}
    >
      <span
        className={`flex h-9 w-9 items-center justify-center rounded-lg [&_svg]:h-[18px] [&_svg]:w-[18px] ${
          primary
            ? "bg-blue-500/12 text-blue-600 dark:bg-blue-400/15 dark:text-blue-300"
            : "bg-fill text-ink-muted"
        }`}
      >
        {icon}
      </span>
      <span className="block">
        <span className="block text-sm font-semibold text-ink-strong">{title}</span>
        <span className="mt-1 block text-xs leading-relaxed text-ink-muted">{description}</span>
      </span>
      {/* After the name in reading order; drawn in the corner. */}
      {badge && (
        <span className="absolute right-3 top-3 rounded-full border border-line-subtle px-2 py-0.5 text-[10px] font-medium text-ink-muted">
          {badge}
        </span>
      )}
    </button>
  );
}
