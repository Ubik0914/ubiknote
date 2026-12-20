"use client";

import { useEffect, useMemo, useRef, useState } from "react";

import { useIsDark } from "@/components/use-is-dark";
import {
  SANDBOX_ALLOW,
  SANDBOX_MEASURE_REQUEST,
  SANDBOX_PLACEHOLDER_HEIGHT,
  buildSandboxDocument,
  sandboxResizeHeight,
} from "@/lib/markdown/html-sandbox";

/**
 * Renders a ```sandbox block: the HTML inside it, in a frame of its own.
 *
 * Why a frame at all, and what the sandbox withholds, is in
 * lib/markdown/html-sandbox.ts. What is here is the part that has to touch the
 * DOM: the document the frame is handed, and the height it reports back.
 */
export function HtmlSandbox({
  html,
  csp,
  title = "Sandboxed HTML",
  bare = false,
}: {
  html: string;
  /** See `buildSandboxDocument`. */
  csp?: string;
  title?: string;
  /** Without the border and margin, for a frame that is the whole of a dialog. */
  bare?: boolean;
}) {
  const dark = useIsDark();
  const ref = useRef<HTMLIFrameElement | null>(null);
  // The height is stored *with* the document it was measured for, so a new
  // document simply has no height yet — rather than an effect reaching in to
  // clear the old one, which would be a render caused by a render.
  const [measured, setMeasured] = useState<{ doc: string; height: number } | null>(
    null,
  );

  // The frame cannot read this page's custom properties, so the two that stop
  // unstyled text looking foreign are read here and written into it. Read at
  // render rather than kept in state: they change with the theme, which is
  // already what `dark` re-renders on.
  const inherited = useMemo(() => {
    if (typeof window === "undefined") {
      return { font: "system-ui, sans-serif", color: "#171717" };
    }
    const cs = getComputedStyle(document.documentElement);
    return {
      font: cs.getPropertyValue("--wsd-note-font").trim() || "system-ui, sans-serif",
      color: cs.getPropertyValue("--foreground").trim() || (dark ? "#ededed" : "#171717"),
    };
  }, [dark]);

  const doc = useMemo(
    () => buildSandboxDocument({ html, dark, csp, ...inherited }),
    [html, dark, csp, inherited],
  );

  // The frame is opaque-origin, so its messages arrive with `origin: "null"`
  // and the origin cannot tell one frame from another. The sender's window
  // can: this listener is on `window`, so every frame on the page reaches it,
  // and two sandboxes in one note would otherwise resize each other.
  useEffect(() => {
    function onMessage(event: MessageEvent) {
      if (event.source !== ref.current?.contentWindow) return;
      const height = sandboxResizeHeight(event.data);
      if (height !== null) setMeasured({ doc, height });
    }
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, [doc]);

  const reported = measured?.doc === doc ? measured.height : null;

  return (
    // The border is the wrapper's, not the frame's. On the frame it was inside
    // the height being set — `box-sizing: border-box` — so the frame's viewport
    // came out two pixels shorter than the content it had just measured, and
    // every sandbox in the app had two pixels of scroll in it. Two pixels is
    // enough: the wheel goes to whatever is under the pointer, so crossing a
    // frame stopped the page. Out here the frame's box is exactly the content
    // height, and `overflow-hidden` keeps the corners rounded over it.
    <div className={bare ? "overflow-hidden" : "my-4 overflow-hidden rounded-lg border border-line"}>
      <iframe
        ref={ref}
        // `srcDoc`, not a `src`: nothing is fetched, so there is no URL for a
        // note to point somewhere of its own choosing.
        srcDoc={doc}
        sandbox={SANDBOX_ALLOW}
        referrerPolicy="no-referrer"
        loading="lazy"
        title={title}
        // The frame reports its height on its own, but only when the number
        // changes — so one sent before this listener existed is one that never
        // comes again, leaving the frame at the placeholder with its content
        // cut off there. Asking on load costs a message and removes the race.
        onLoad={() => {
          ref.current?.contentWindow?.postMessage({ [SANDBOX_MEASURE_REQUEST]: 1 }, "*");
        }}
        className="block w-full bg-transparent transition-[height] duration-150"
        style={{ height: reported ?? SANDBOX_PLACEHOLDER_HEIGHT }}
      />
    </div>
  );
}
