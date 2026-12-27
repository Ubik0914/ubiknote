"use client";

import Link from "next/link";

import { useT } from "@/components/i18n";
import { emit } from "@/lib/workspace/events";

export type NoteLoadReason = "disconnected" | "readOnly" | "forbidden" | "invalidPath" | "failed";

/** Reasons a reload can settle. */
const RELOADABLE: readonly NoteLoadReason[] = ["disconnected", "failed"];

export function NoteLoadError({
  reason,
  owner,
  repo,
}: {
  reason: NoteLoadReason;
  owner: string;
  repo: string;
}) {
  const t = useT();
  function openPalette() {
    emit("open-palette");
  }

  return (
    <div className="flex flex-1 flex-col items-center justify-center gap-4 p-8">
      <p className="text-sm text-ink-dim">{t(`noteLoad.${reason}`)}</p>
      <div className="flex flex-wrap justify-center gap-2">
        {RELOADABLE.includes(reason) && (
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="rounded-md border border-line px-3 py-1.5 text-sm text-ink-secondary hover:bg-fill-soft"
          >
            {t("notConnected.reload")}
          </button>
        )}
        <Link
          href={`/workspace/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}`}
          className="rounded-md border border-line px-3 py-1.5 text-sm text-ink-secondary hover:bg-fill-soft"
        >
          {t("noteLoad.home")}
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
