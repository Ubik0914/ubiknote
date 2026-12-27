"use client";

import { ExitWorkspaceLink } from "@/components/exit-workspace-link";
import { type Locale, type MessageKey, translate } from "@/lib/i18n/locale";

/** Why a workspace did not open. */
export type UnavailableReason = "notConnected" | "notFound" | "forbidden" | "failed";

const COPY: Record<UnavailableReason, { title: MessageKey; body: MessageKey }> = {
  notConnected: { title: "notConnected.title", body: "notConnected.body" },
  notFound: { title: "repoNotFound.title", body: "repoNotFound.body" },
  forbidden: { title: "repoForbidden.title", body: "repoForbidden.body" },
  failed: { title: "repoFailed.title", body: "repoFailed.body" },
};

/**
 * A workspace that could not be opened, with the way on from it.
 *
 * Not connected is most often a repository just made from this app: with the
 * App limited to selected repositories, GitHub can refuse to add the new one
 * to it. Not found covers the same thing seen from outside, since GitHub
 * answers 404 for a private repository a token may not see. Both, and a
 * refusal, are settled on GitHub, so those screens link there; any other
 * failure only offers the reload.
 *
 * `locale` is resolved by the layout, for the reason given in EmptyRepo.
 */
export function RepoUnavailable({
  reason,
  fullName,
  settingsUrl,
  locale,
}: {
  reason: UnavailableReason;
  fullName: string;
  settingsUrl: string;
  locale: Locale;
}) {
  return (
    <div className="flex flex-1 flex-col items-center justify-center gap-4 p-8 text-center">
      <div className="max-w-md">
        <p className="break-words text-sm text-ink-soft">
          {translate(locale, COPY[reason].title, { repo: fullName })}
        </p>
        <p className="mt-1 text-xs text-ink-muted">{translate(locale, COPY[reason].body)}</p>
      </div>
      <div className="flex flex-wrap items-center justify-center gap-3">
        {reason !== "failed" && (
          <a
            href={settingsUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="rounded-md bg-inverse px-3 py-1.5 text-xs font-medium text-on-inverse hover:bg-inverse-hover"
          >
            {translate(locale, "notConnected.open")}
          </a>
        )}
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
