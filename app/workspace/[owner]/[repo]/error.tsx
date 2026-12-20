"use client"; // Error boundaries must be Client Components

import { useEffect } from "react";

import { ExitWorkspaceLink } from "@/components/exit-workspace-link";

/** Catches runtime errors in workspace pages; renders inside the workspace shell. */
export default function WorkspaceError({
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
    <main className="flex min-h-0 flex-1 flex-col items-center justify-center overflow-hidden p-8">
      <div className="flex w-full max-w-sm flex-col items-center gap-4 text-center">
        <h2 className="text-lg font-semibold text-ink-strong">
          Failed to load this page
        </h2>
        <p className="text-sm text-ink-secondary">
          Something went wrong while loading this part of the workspace. It may be
          a temporary network or GitHub issue.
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
    </main>
  );
}
