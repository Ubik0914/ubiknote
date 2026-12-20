"use client"; // Error boundaries must be Client Components

import { useEffect } from "react";

import { ExitWorkspaceLink } from "@/components/exit-workspace-link";

export default function Error({
  error,
  unstable_retry,
}: {
  error: Error & { digest?: string };
  unstable_retry: () => void;
}) {
  useEffect(() => {
    console.error(error);
  }, [error]);

  return (
    <div className="flex min-h-dvh flex-1 flex-col items-center justify-center bg-zinc-50 px-6 dark:bg-black">
      <div className="flex w-full max-w-sm flex-col items-center gap-4 rounded-lg border border-line-subtle bg-surface-deep p-8 text-center shadow-sm">
        <h1 className="text-xl font-semibold text-ink-strong">
          Something went wrong
        </h1>
        <p className="text-sm text-ink-secondary">
          An unexpected error occurred. It may be temporary — trying again
          often fixes it.
          {error.digest && (
            <span className="mt-2 block font-mono text-xs text-ink-hint">
              Error ID: {error.digest}
            </span>
          )}
        </p>
        <div className="flex w-full gap-2">
          <button
            type="button"
            onClick={() => unstable_retry()}
            className="flex-1 rounded-md bg-inverse px-4 py-2 text-sm font-medium text-on-inverse hover:bg-inverse-hover"
          >
            Try again
          </button>
          <ExitWorkspaceLink
            href="/"
            className="flex-1 rounded-md border border-line px-4 py-2 text-sm text-ink-secondary hover:bg-fill-soft"
          >
            Home
          </ExitWorkspaceLink>
        </div>
      </div>
    </div>
  );
}
