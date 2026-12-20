"use client";

import { useEffect, useRef, useState } from "react";

import { useIsDark } from "@/components/use-is-dark";
import {
  type EmbedProvider,
  embedProviderFor,
  embedResizeHeight,
  embedSrc,
} from "@/lib/markdown/link-embed";

// Renders a ```embed block: a player for the URL inside it.
//
// The frame's `src` is built by `embedProviderFor` from a fixed allowlist, so
// it is always a URL this app constructed — a note can only choose *which*
// allowlisted thing to show, never what the frame loads. That is why this needs
// no change to the HTML sanitizer, which goes on stripping raw `<iframe>` from
// note markup exactly as before.

export function LinkEmbed({ url }: { url: string }) {
  const trimmed = url.trim();
  const provider = embedProviderFor(trimmed);

  // Nothing on the allowlist matches — show the link rather than an empty box.
  if (!provider) {
    return (
      <p className="my-3">
        <a href={trimmed} target="_blank" rel="noopener noreferrer nofollow">
          {trimmed}
        </a>
      </p>
    );
  }
  return <EmbedFrame url={trimmed} provider={provider} />;
}

function EmbedFrame({
  url,
  provider,
}: {
  url: string;
  provider: EmbedProvider;
}) {
  const dark = useIsDark();
  const ref = useRef<HTMLIFrameElement | null>(null);
  const [reported, setReported] = useState<number | null>(null);

  const { sizing, frameOrigin } = provider;
  const auto = sizing.kind === "auto";

  // A frame whose height only its own content knows (a post: one line, or a
  // photo and a quoted thread) reports it by postMessage. Until then — and if
  // the message never comes, because the frame was blocked or the provider
  // changed the protocol — the floor from the provider row is what shows.
  useEffect(() => {
    if (!auto) return;
    function onMessage(event: MessageEvent) {
      // Identity of the sending window, not just its origin: this listener is
      // on `window`, so every frame on the page reaches it and two embeds of
      // the same provider would otherwise resize each other.
      if (event.source !== ref.current?.contentWindow) return;
      if (event.origin !== frameOrigin) return;
      const height = embedResizeHeight(event.data);
      if (height !== null) setReported(height);
    }
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, [auto, frameOrigin]);

  // Two shapes, one frame: a fixed ratio holds its own space with padding
  // (nothing to measure, no reflow when it loads), while an auto height is a
  // plain height that grows once the frame says how tall it is.
  const boxStyle =
    sizing.kind === "auto"
      ? { height: reported ?? sizing.minHeight }
      : { paddingBottom: `${sizing.aspectRatio}%` };

  return (
    <div className="my-4">
      <div
        className={`relative w-full overflow-hidden rounded-lg border border-[var(--wsd-border)] ${
          // A player letterboxes its own video, so black is the right ground
          // for it; a post is a page of text and would flash black on load.
          auto
            ? "bg-[var(--wsd-pre-bg)] transition-[height] duration-200"
            : "bg-black"
        }`}
        style={boxStyle}
      >
        <iframe
          ref={ref}
          src={embedSrc(provider, dark)}
          title={`${provider.name} embed`}
          loading="lazy"
          sandbox={provider.sandbox}
          referrerPolicy="strict-origin-when-cross-origin"
          allowFullScreen
          // The frame gets its own scrollbar when a post is taller than the
          // floor, so a frame that never reports a height stays readable.
          className="absolute inset-0 h-full w-full border-0"
        />
      </div>
      <a
        href={url}
        target="_blank"
        rel="noopener noreferrer nofollow"
        className="mt-1 inline-block text-xs text-[var(--wsd-muted)]"
      >
        {provider.name} で開く
      </a>
    </div>
  );
}
