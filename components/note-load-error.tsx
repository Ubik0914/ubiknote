"use client";

import Link from "next/link";
import { emit } from "@/lib/workspace/events";

export function NoteLoadError({
  message,
  owner,
  repo,
}: {
  message: string;
  owner: string;
  repo: string;
}) {
  function openPalette() {
    emit("open-palette");
  }

  return (
    <div className="flex flex-1 flex-col items-center justify-center gap-4 p-8">
      <p className="text-sm text-ink-dim">{message}</p>
      <div className="flex flex-wrap justify-center gap-2">
        <Link
          href={`/workspace/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}`}
          className="rounded-md border border-line px-3 py-1.5 text-sm text-ink-secondary hover:bg-fill-soft"
        >
          Back to Workspace
        </Link>
        <button
          type="button"
          onClick={openPalette}
          className="rounded-md border border-line px-3 py-1.5 text-sm text-ink-secondary hover:bg-fill-soft"
        >
          Search (⌘G)
        </button>
      </div>
    </div>
  );
}
