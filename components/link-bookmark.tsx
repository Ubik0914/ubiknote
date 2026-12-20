"use client";

import { useEffect, useState } from "react";

import type { LinkMetadata } from "@/lib/markdown/link-metadata";
import { mentionLabel } from "@/lib/markdown/link-paste";

// Renders a ```bookmark block: a card showing the linked page's title and
// description.
//
// The note stores only the URL, so the card never goes stale in the file and
// the note stays portable. The metadata is fetched through this app's own
// `/api/link-preview`, which is what keeps the reader's browser from having to
// talk to the linked site — and what makes the SSRF guard on that route the
// single place this whole feature's network access is controlled.
//
// Everything below degrades to a plain link: before the fetch resolves, if it
// fails, and if the page turns out to have no metadata worth showing.

/** The outcome for one URL. `data: null` means "asked, got nothing usable". */
type Fetched = { url: string; data: LinkMetadata | null };

export function LinkBookmark({ url }: { url: string }) {
  const trimmed = url.trim();
  const [fetched, setFetched] = useState<Fetched | null>(null);

  useEffect(() => {
    let alive = true;
    fetch(`/api/link-preview?url=${encodeURIComponent(trimmed)}`)
      .then((res) => (res.ok ? res.json() : Promise.reject(new Error("failed"))))
      .then((data: LinkMetadata) => {
        if (alive) setFetched({ url: trimmed, data });
      })
      .catch(() => {
        if (alive) setFetched({ url: trimmed, data: null });
      });
    return () => {
      alive = false;
    };
  }, [trimmed]);

  // Derived rather than a separate "loading" state, so a result for a previous
  // URL can never be shown against the current one.
  const settled = fetched?.url === trimmed;
  const data = settled ? fetched.data : null;
  const host = mentionLabel(trimmed);

  return (
    <a
      href={trimmed}
      target="_blank"
      rel="noopener noreferrer nofollow"
      className="my-4 flex items-stretch gap-3 overflow-hidden rounded-lg border border-[var(--wsd-border)] no-underline transition-colors hover:bg-[color-mix(in_srgb,var(--wsd-muted)_8%,transparent)]"
    >
      <span className="min-w-0 flex-1 p-3">
        <span className="block truncate font-medium text-[var(--wsd-heading)]">
          {data?.title ?? trimmed}
        </span>
        {data?.description && (
          <span className="mt-1 line-clamp-2 block text-sm text-[var(--wsd-muted)]">
            {data.description}
          </span>
        )}
        <span className="mt-2 block truncate text-xs text-[var(--wsd-muted)]">
          {data?.siteName ? `${data.siteName} · ${host}` : host}
          {!settled && " · 読み込み中…"}
        </span>
      </span>
      {data?.image && (
        // eslint-disable-next-line @next/next/no-img-element -- an arbitrary third-party host; next/image would need each one allowlisted
        <img
          src={data.image}
          alt=""
          loading="lazy"
          referrerPolicy="no-referrer"
          className="hidden h-[104px] w-[168px] shrink-0 object-cover sm:block"
        />
      )}
    </a>
  );
}
