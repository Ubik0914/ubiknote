"use client";

import { Component, useEffect, useState, type ReactNode } from "react";

import { ExitWorkspaceLink } from "@/components/exit-workspace-link";
import { translate, type MessageKey } from "@/lib/i18n/locale";
import {
  recoverLocalWorkspace,
  recoveryLocale,
  resetLocalWorkspaceByHand,
} from "@/lib/workspace/local-recovery";

/**
 * What the local workspace shows once opening has failed: nothing to read, and
 * no question to answer — it resets and starts again at the store question
 * (lib/workspace/local-recovery.ts). Only when the automatic resets have been
 * spent does it stop and offer the way out by hand.
 */
export function LocalRecovery({ reason }: { reason: unknown }) {
  // Its own translator: this can be drawn outside the workspace shell, where
  // there is no language provider — and the shell is what failed to open.
  const [locale] = useState(recoveryLocale);
  const t = (key: MessageKey) => translate(locale, key);
  const [gaveUp, setGaveUp] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let alive = true;
    void recoverLocalWorkspace(reason).then((reloading) => {
      if (alive && !reloading) setGaveUp(true);
    });
    return () => {
      alive = false;
    };
  }, [reason]);

  if (!gaveUp) {
    return (
      <div
        role="status"
        className="flex min-h-0 flex-1 items-center justify-center p-6 text-sm text-ink-muted"
      >
        {t("local.recover.working")}
      </div>
    );
  }

  return (
    <div className="flex min-h-0 flex-1 items-center justify-center p-6">
      <div role="alert" className="flex w-full max-w-sm flex-col gap-4">
        <h1 className="text-lg font-semibold text-ink-strong">
          {t("local.recover.failed.title")}
        </h1>
        <p className="text-sm text-ink-secondary">
          {t("local.recover.failed.body")}
        </p>
        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            disabled={busy}
            onClick={() => {
              setBusy(true);
              void resetLocalWorkspaceByHand();
            }}
            className="rounded-md bg-inverse px-4 py-2 text-sm font-medium text-on-inverse hover:bg-inverse-hover disabled:opacity-50"
          >
            {t("local.recover.failed.reset")}
          </button>
          {/* Clears the saved workspace on the way, or "/" would send us
              straight back here. */}
          <ExitWorkspaceLink
            href="/"
            className="text-sm text-ink-secondary underline-offset-2 hover:underline"
          >
            {t("shell.toGitHubWorkspace")}
          </ExitWorkspaceLink>
        </div>
      </div>
    </div>
  );
}

/**
 * Catches what throws while the local workspace renders — the shell, and the
 * pages inside it — and hands it to the reset rather than to the app's generic
 * error page, whose "Try again" would only render the same state again.
 */
export class LocalErrorBoundary extends Component<
  { children: ReactNode },
  { error: unknown; failed: boolean }
> {
  state = { error: null as unknown, failed: false };

  static getDerivedStateFromError(error: unknown) {
    return { error, failed: true };
  }

  render() {
    if (this.state.failed) return <LocalRecovery reason={this.state.error} />;
    return this.props.children;
  }
}
