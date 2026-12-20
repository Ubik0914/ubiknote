"use client";

import { useEffect, useState } from "react";

import { SignOutButton } from "@/components/sign-out-button";
import { RefreshIcon } from "@/components/workspace-icons";

/**
 * The screen a GitHub API rate limit (429) lands on. It shows up in the two
 * places that can render nothing but GitHub data — the "/" entry redirect and
 * the workspace layout — where the limit is a dead end: reloading just hits it
 * again until GitHub's window resets.
 *
 * So the notice does two things the earlier bare buttons didn't: it counts the
 * wait down from the `Retry-After` GitHub sent (keeping "Try again" disabled
 * until it's worth pressing), and it always offers a sign-out — the real way
 * out, since signing back in (or as another account) sidesteps the limit.
 * Retry is the primary button; sign-out sits below it as a quieter link.
 */
function formatRemaining(seconds: number): string {
  if (seconds >= 60) {
    const m = Math.floor(seconds / 60);
    const s = seconds % 60;
    return `${m}:${String(s).padStart(2, "0")}`;
  }
  return `${seconds}s`;
}

export function RateLimitNotice({
  retryAfterSeconds,
}: {
  retryAfterSeconds?: number;
}) {
  const [remaining, setRemaining] = useState(() =>
    retryAfterSeconds && retryAfterSeconds > 0
      ? Math.min(Math.ceil(retryAfterSeconds), 60 * 60)
      : 0,
  );

  useEffect(() => {
    if (remaining <= 0) return;
    const id = setTimeout(() => setRemaining((s) => Math.max(0, s - 1)), 1000);
    return () => clearTimeout(id);
  }, [remaining]);

  const waiting = remaining > 0;

  return (
    <main className="flex min-h-0 flex-1 flex-col items-center justify-center overflow-hidden p-8">
      <div className="flex w-full max-w-sm flex-col items-center gap-5 text-center">
        <div className="flex flex-col gap-2">
          <h2 className="text-lg font-semibold text-ink-strong">
            GitHub rate limit reached
          </h2>
          <p className="text-sm leading-relaxed text-ink-muted">
            GitHub is briefly limiting requests from your account.{" "}
            {waiting
              ? "You can try again when the countdown ends,"
              : "Try again in a moment,"}{" "}
            or sign out and back in — optionally as another account.
          </p>
        </div>

        {waiting && (
          <div
            className="flex items-baseline gap-1.5 tabular-nums"
            aria-live="polite"
          >
            <span className="text-2xl font-semibold tracking-tight text-zinc-800 dark:text-zinc-100">
              {formatRemaining(remaining)}
            </span>
            <span className="text-xs text-ink-faint">
              until you can retry
            </span>
          </div>
        )}

        <div className="mt-1 flex w-full max-w-[15rem] flex-col items-center gap-3">
          <button
            type="button"
            onClick={() => window.location.reload()}
            disabled={waiting}
            className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-inverse px-4 py-2.5 text-sm font-medium text-on-inverse transition-colors hover:bg-inverse-hover disabled:cursor-not-allowed disabled:opacity-40"
          >
            <RefreshIcon />
            Try again
          </button>
          <SignOutButton className="rounded text-sm text-ink-muted underline-offset-4 transition-colors hover:text-ink hover:underline" />
        </div>
      </div>
    </main>
  );
}
