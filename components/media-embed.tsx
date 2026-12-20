"use client";

// An attachment embedded in a note — `![[recording.mp3]]`, `![[paper.pdf]]` —
// drawn as what it is: an audio player, a video player, or the browser's own
// PDF viewer with a way to open it full size. Images stay images
// (markdown-view.tsx's ImageRenderer); this is everything else in
// lib/workspace/media.ts.
//
// The renderer marks these by kind (lib/markdown/transform.ts, MEDIA_TITLE) on
// an ordinary Markdown image, which is what lets them through the sanitizer:
// no raw <audio> or <iframe> ever comes from a note — this component builds
// them from a URL the backend produced.
//
// A local workspace has no server to fetch from: its attachments are bytes in
// this browser (lib/workspace/local-store.ts). Their URL is a path under
// LOCAL_MEDIA_PREFIX that nothing serves; useMediaUrl turns it into a blob URL
// of the stored bytes, and gives it back when the embed goes away.

import { useEffect, useState } from "react";

import { LOCAL_MEDIA_PREFIX, getLocalMediaBlob } from "@/lib/workspace/local-media";
import type { MediaKind } from "@/lib/workspace/media";
import { ExternalIcon } from "@/components/ui-glyphs";

/** The URL to load: as given, or a blob of the local workspace's bytes. */
export function useMediaUrl(src: string | undefined): string | undefined {
  const local = src?.startsWith(LOCAL_MEDIA_PREFIX) ? src : null;
  const [blobUrl, setBlobUrl] = useState<{ src: string; url: string } | null>(null);
  useEffect(() => {
    if (!local) return;
    let url: string | null = null;
    let alive = true;
    void getLocalMediaBlob(local).then((blob) => {
      if (!alive || !blob) return;
      url = URL.createObjectURL(blob);
      setBlobUrl({ src: local, url });
    });
    return () => {
      alive = false;
      if (url) URL.revokeObjectURL(url);
    };
  }, [local]);
  if (!local) return src;
  return blobUrl && blobUrl.src === local ? blobUrl.url : undefined;
}

export function MediaEmbed({
  src,
  kind,
  label,
  line,
}: {
  src: string | undefined;
  kind: Exclude<MediaKind, "image">;
  /** The file's name (or the embed's alias), shown with it. */
  label: string;
  line?: number;
}) {
  const url = useMediaUrl(src);
  // A press on a player is for the player, not for the note under it (the
  // read view puts the caret where it is clicked).
  const keep = (e: React.SyntheticEvent) => e.stopPropagation();

  if (kind === "audio") {
    return (
      <span className="wsd-media wsd-media-audio" data-line={line} onClick={keep}>
        <span className="wsd-media-name">{label}</span>
        <audio controls preload="metadata" src={url} aria-label={label} />
      </span>
    );
  }
  if (kind === "video") {
    return (
      <span className="wsd-media wsd-media-video" data-line={line} onClick={keep}>
        <video controls playsInline preload="metadata" src={url} aria-label={label} />
      </span>
    );
  }
  return (
    <span className="wsd-media wsd-media-pdf" data-line={line} onClick={keep}>
      <span className="wsd-media-bar">
        <span className="wsd-media-badge" aria-hidden="true">
          PDF
        </span>
        <span className="wsd-media-name">{label}</span>
        {url && (
          <a href={url} target="_blank" rel="noopener noreferrer" className="wsd-media-open">
            <ExternalIcon />
            <span className="sr-only">{label}</span>
          </a>
        )}
      </span>
      {url ? (
        <iframe src={url} title={label} className="wsd-media-frame" />
      ) : (
        <span className="wsd-media-frame wsd-media-loading" aria-hidden="true" />
      )}
    </span>
  );
}
