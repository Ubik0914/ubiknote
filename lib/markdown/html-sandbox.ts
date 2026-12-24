// A ```html fence: the HTML inside it, rendered, inside a frame that can do
// nothing to the app around it.
//
// Raw HTML in a note already renders — rehype-raw turns it into real DOM — but
// `sanitize-schema.ts` strips it down to GitHub's safe subset first, because
// that markup lands *in this page*: a `<script>` there runs with the session,
// the token-bearing API routes and every other note's DOM in reach. That is the
// right answer for markup in the page and the wrong one for the thing people
// actually want, which is to see a piece of HTML — styles, scripts and all —
// come out the way it would in a browser.
//
// So it is given a browser of its own. The fence's contents become the whole
// document of an `<iframe srcdoc>` whose `sandbox` withholds
// `allow-same-origin`, which puts it in an opaque origin: no cookies, no
// storage, no reading of this document, nothing shared with the app but the
// pixels it is drawn in. Nothing is sanitized on the way in, because nothing
// has to be — the containment is the frame, not a filter.

/**
 * Fence languages drawn as a page in a frame: ```html.
 *
 * Whether they are is the reader's choice (Settings → 編集と保存, the
 * `htmlBlocks` setting): with "text" the block stays its highlighted source,
 * for notes that show markup rather than a page. A ```sandbox fence used to be
 * the way to ask for the page; it is gone, and such a block is now plain code.
 */
export const HTML_FENCES = new Set(["html"]);

export function isHtmlFence(lang: string | null | undefined): boolean {
  return typeof lang === "string" && HTML_FENCES.has(lang.toLowerCase());
}

/**
 * What the frame is allowed to do.
 *
 * `allow-scripts` and nothing else, and the omissions are the feature:
 *
 * - **no `allow-same-origin`** — the one that matters. With it, a frame that
 *   also has `allow-scripts` is same-origin with this app and can reach into
 *   it, including removing its own sandbox attribute. Without it the frame has
 *   an opaque origin: `document.cookie` is empty, storage throws, and the
 *   parent is cross-origin to it.
 * - **no `allow-forms`, `allow-popups`, `allow-top-navigation`** — a sandbox
 *   cannot steal what it cannot reach, but it can still *look* like something.
 *   Withholding these means a convincing fake sign-in rendered in a note has
 *   nowhere to submit to, no window to open and no way to move the page it
 *   sits in.
 * - **no `allow-modals`** — `alert()` in a loop is somebody else's page
 *   holding this one hostage.
 * - **no `allow-downloads`** — a note should not be able to hand the reader a
 *   file they did not ask for.
 */
export const SANDBOX_ALLOW = "allow-scripts";

/**
 * What the frame is drawn at before it has said how tall it is — a box big
 * enough to read as "something is loading here" rather than a hairline.
 */
export const SANDBOX_PLACEHOLDER_HEIGHT = 120;
/**
 * The range a reported height is held to. The floor is small on purpose: once
 * the frame has measured itself, a one-line fragment should be one line tall,
 * not padded out to the placeholder.
 *
 * The ceiling is a sanity bound and nothing more. It used to be 4,000 — a
 * figure meant to stop a note taking the page over, which it did, by cutting
 * real dashboards off at the knees: a month-by-month spending board came to
 * 5,646px at phone width, so a third of it was only reachable by scrolling
 * *inside* the frame, which is the one thing a note should never ask of a
 * reader. A tall embed in a note is simply a tall note, and the page already
 * knows how to scroll. What is left here guards against a runaway number, not
 * against a long document.
 */
export const SANDBOX_MIN_HEIGHT = 24;
export const SANDBOX_MAX_HEIGHT = 20_000;

/** Identifies the resize messages this app's own injected script sends. */
const RESIZE_CHANNEL = "websidian:sandbox-height";

/**
 * What the parent sends *into* the frame to ask for its height again.
 *
 * The frame reports on its own, but only when the number changes — so a
 * report that lands before the parent is listening is a report that never
 * comes again, and the frame sits at the placeholder height for good with its
 * content cut off at 120 pixels. The parent cannot know whether it missed
 * one, so it asks on every load instead, and an answer that repeats a height
 * it already has costs nothing.
 */
export const SANDBOX_MEASURE_REQUEST = "websidian:sandbox-measure";

/**
 * Reads a height out of a message from the frame, or `null` for anything else.
 *
 * The frame is opaque-origin, so its messages arrive with `origin: "null"` and
 * the origin cannot be used to tell them apart — the caller matches on
 * `event.source` (the frame's own window) instead, and this only has to decide
 * whether the payload is one of ours. Clamped, so a frame cannot ask for a
 * megapixel of the page.
 */
export function sandboxResizeHeight(data: unknown): number | null {
  if (typeof data !== "object" || data === null) return null;
  const channel = (data as Record<string, unknown>)[RESIZE_CHANNEL];
  if (typeof channel !== "number" || !Number.isFinite(channel)) return null;
  return Math.min(Math.max(Math.ceil(channel), SANDBOX_MIN_HEIGHT), SANDBOX_MAX_HEIGHT);
}

/**
 * The script the frame runs to report its own height.
 *
 * Appended after the note's HTML so it measures the finished document, and in
 * its own `<script>` so an exception in the note's scripts does not take it
 * with them. It reports once the document is up and again whenever the content
 * changes size — a web font landing, an image decoding, the note's own script
 * adding a row.
 *
 * It measures the *content*, never `documentElement.scrollHeight`. That one is
 * never smaller than the frame's own viewport, and the frame's viewport is the
 * height the parent set from the last report — so measuring it makes the frame
 * its own input: it can never shrink except by converging on the way down, a
 * few frames at a time. The body's box is content-driven, and the lowest edge
 * of its children covers what escapes that box (a collapsed top margin, a
 * float, something positioned).
 */
const RESIZE_SCRIPT = `
(function () {
  var last = -1;
  function measure() {
    var b = document.body;
    if (!b) return 0;
    var h = b.getBoundingClientRect().height;
    var kids = b.children;
    for (var i = 0; i < kids.length; i++) {
      var bottom = kids[i].getBoundingClientRect().bottom;
      if (bottom > h) h = bottom;
    }
    return Math.ceil(h);
  }
  function report(force) {
    var h = measure();
    if (h === last && !force) return;
    last = h;
    try { parent.postMessage({ ${JSON.stringify(RESIZE_CHANNEL)}: h }, "*"); } catch (e) {}
  }
  // The parent asking. It does so once the frame has loaded, because its own
  // listener may well have been attached after the reports above were sent.
  addEventListener("message", function (e) {
    if (e.data && e.data[${JSON.stringify(SANDBOX_MEASURE_REQUEST)}]) report(true);
  });
  if (typeof ResizeObserver === "function") {
    try {
      var ro = new ResizeObserver(report);
      ro.observe(document.body);
      for (var i = 0; i < document.body.children.length; i++) {
        ro.observe(document.body.children[i]);
      }
    } catch (e) {}
  }
  addEventListener("load", report);
  setTimeout(report, 0);
  setTimeout(report, 300);
})();
`;

/**
 * The document the frame is given: the note's HTML, with just enough around it
 * that a bare fragment does not look like a foreign object dropped in the page.
 *
 * The frame cannot read this document's CSS variables — it is a separate
 * document in another origin — so the few that matter are written into it as
 * literals by the caller. Everything else is left alone: no reset beyond the
 * margin, so the author's own CSS decides, and a transparent background so a
 * fragment with no styling of its own sits on the note's paper rather than on
 * a white card.
 */
export function buildSandboxDocument({
  html,
  dark,
  font,
  color,
  csp,
}: {
  html: string;
  dark: boolean;
  /**
   * A content security policy for the frame, for content that should not
   * reach the network at all (a plugin, lib/plugins/plugin.ts). A note's own
   * ```sandbox has none: fetching is part of what an HTML page may do.
   */
  csp?: string;
  /** Font stack to inherit, so unstyled text matches the note around it. */
  font: string;
  /** Text colour to inherit, for the same reason. */
  color: string;
}): string {
  return `<!doctype html>
<html${dark ? ' class="dark"' : ""}>
<head>
<meta charset="utf-8">
${csp ? `<meta http-equiv="Content-Security-Policy" content="${csp.replace(/"/g, "&quot;")}">\n` : ""}<meta name="viewport" content="width=device-width, initial-scale=1">
<style>
  :root { color-scheme: ${dark ? "dark" : "light"}; }
  html, body { background: transparent; }
  html {
    /* The frame does not scroll vertically. It is exactly as tall as what it
       holds, so there is nothing below the fold to scroll to — and a frame
       that scrolls at all is a frame that swallows the wheel when the pointer
       crosses it, stopping the page under it dead. With no vertical overflow
       of its own, the wheel chains out to the page, which is the one thing
       the reader is actually trying to scroll.

       Horizontal is left alone: content wider than the frame is the author's
       own, hiding it would lose it, and a sideways scroll inside a block does
       not fight the page's vertical one. */
    overflow-x: auto;
    overflow-y: hidden;
  }
  body {
    margin: 0;
    /* A block formatting context, so a first child's top margin stays inside
       the body instead of collapsing out through it. Without this the body's
       own box is shorter than what is drawn, and the height reported back is
       short by exactly that margin — a fragment that starts with a heading
       would be clipped by its own leading. */
    display: flow-root;
    font-family: ${font};
    color: ${color};
    overflow-wrap: break-word;
  }
  img, video, canvas, svg, iframe { max-width: 100%; }
</style>
</head>
<body>
${html}
<script>${RESIZE_SCRIPT}<\/script>
</body>
</html>`;
}
