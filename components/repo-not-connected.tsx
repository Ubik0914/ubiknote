"use client";

import { ExitWorkspaceLink } from "@/components/exit-workspace-link";
import { type Locale, translate } from "@/lib/i18n/locale";

/**
 * A repository the GitHub App has not been granted.
 *
 * Most often one just made from this app: with the App limited to selected
 * repositories, GitHub can refuse to add the new one to it, and the person
 * lands here a second after pressing "Create repository". Only they can grant
 * the access, on GitHub, so the screen links there and offers the reload.
 *
 * `locale` is resolved by the layout, for the reason given in EmptyRepo.
 */
export function RepoNotConnected({
  fullName,
  settingsUrl,
  locale,
}: {
  fullName: string;
  settingsUrl: string;
  locale: Locale;
}) {
  return (
    <div className="flex flex-1 flex-col items-center justify-center gap-4 p-8 text-center">
      <div className="max-w-md">
        <p className="break-words text-sm text-ink-soft">
          {translate(locale, "notConnected.title", { repo: fullName })}
        </p>
        <p className="mt-1 text-xs text-ink-muted">{translate(locale, "notConnected.body")}</p>
      </div>
      <div className="flex flex-wrap items-center justify-center gap-3">
        <a
          href={settingsUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="rounded-md bg-inverse px-3 py-1.5 text-xs font-medium text-on-inverse hover:bg-inverse-hover"
        >
          {translate(locale, "notConnected.open")}
        </a>
        <button
          type="button"
          onClick={() => window.location.reload()}
          className="rounded-md border border-line px-3 py-1.5 text-xs text-ink-secondary hover:bg-fill-soft"
        >
          {translate(locale, "notConnected.reload")}
        </button>
        <ExitWorkspaceLink
          href="/"
          className="rounded-md border border-line px-3 py-1.5 text-xs text-ink-secondary hover:bg-fill-soft"
        >
          {translate(locale, "home.title")}
        </ExitWorkspaceLink>
      </div>
    </div>
  );
}
