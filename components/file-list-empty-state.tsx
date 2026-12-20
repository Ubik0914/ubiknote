"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

import { workspaceRootHref } from "@/lib/workspace/workspace-ref";
import { emit } from "@/lib/workspace/events";

type Props = {
  owner: string;
  repo: string;
};

/**
 * Shown in the content area when no note is open (the workspace root). Instead of a
 * file listing it offers a compact launcher: create a note or jump to a file via
 * the search palette. "Close" hides the menu so the empty canvas is left bare; a
 * small affordance brings it back.
 */
export function FileListEmptyState({ owner, repo }: Props) {
  const router = useRouter();
  const [open, setOpen] = useState(true);

  // Resolve to /local for the local workspace, /workspace/<owner>/<repo> otherwise —
  // hardcoding /workspace/… sent the local workspace to a broken GitHub route.
  const base = workspaceRootHref(owner, repo);

  const actions = [
    {
      label: "Create new note",
      hint: "⌘N",
      onClick: () => router.push(`${base}/new?inbox=1`),
    },
    {
      label: "Go to file",
      hint: "⌘G",
      // workspace-shell listens for this and opens the command palette.
      onClick: () => emit("open-palette"),
    },
  ];

  if (!open) {
    return (
      <div className="flex flex-1 items-center justify-center p-8">
        <button
          type="button"
          onClick={() => setOpen(true)}
          className="rounded-full border border-line/70 px-4 py-2 text-sm text-ink-faint transition hover:text-ink-detail"
        >
          Open menu
        </button>
      </div>
    );
  }

  return (
    <div className="flex flex-1 items-center justify-center p-8">
      <div className="flex w-full max-w-xs flex-col gap-1 text-center">
        {actions.map((a) => (
          <button
            key={a.label}
            type="button"
            onClick={a.onClick}
            className="flex items-center justify-center gap-2 rounded-lg px-4 py-3 text-lg font-medium text-blue-600 transition hover:bg-blue-50/70 dark:text-blue-400 dark:hover:bg-blue-950/30"
          >
            {a.label}
            {a.hint && (
              <span className="text-blue-400/70 dark:text-blue-500/70">
                ({a.hint})
              </span>
            )}
          </button>
        ))}
        <button
          type="button"
          onClick={() => setOpen(false)}
          className="rounded-lg px-4 py-3 text-lg font-medium text-ink-muted transition hover:bg-zinc-100/70 dark:hover:bg-zinc-800/50"
        >
          Close
        </button>
      </div>
    </div>
  );
}
