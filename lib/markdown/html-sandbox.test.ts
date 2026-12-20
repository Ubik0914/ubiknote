import { describe, expect, it } from "vitest";

import {
  SANDBOX_ALLOW,
  SANDBOX_MAX_HEIGHT,
  SANDBOX_MIN_HEIGHT,
  buildSandboxDocument,
  isSandboxFence,
  sandboxResizeHeight,
} from "@/lib/markdown/html-sandbox";

describe("isSandboxFence", () => {
  it("claims the fences that mean HTML-in-a-sandbox", () => {
    expect(isSandboxFence("sandbox")).toBe(true);
    expect(isSandboxFence("html-sandbox")).toBe(true);
    expect(isSandboxFence("SANDBOX")).toBe(true);
  });

  it("leaves ```html alone", () => {
    // A note that writes ```html is showing markup to a reader. Running it
    // instead would turn documentation about a page into the page.
    expect(isSandboxFence("html")).toBe(false);
    expect(isSandboxFence("htm")).toBe(false);
    expect(isSandboxFence("xml")).toBe(false);
    expect(isSandboxFence(null)).toBe(false);
    expect(isSandboxFence(undefined)).toBe(false);
  });
});

describe("SANDBOX_ALLOW", () => {
  it("never grants same-origin", () => {
    // The whole containment rests on this. `allow-scripts allow-same-origin`
    // on a frame that is same-origin with its parent lets the frame reach
    // into the parent — including removing its own sandbox attribute.
    expect(SANDBOX_ALLOW.split(/\s+/)).not.toContain("allow-same-origin");
  });

  it("grants scripts and nothing else", () => {
    // Each omission is a decision, so a token appearing here should have to
    // be argued for in a diff rather than slipped in.
    expect(SANDBOX_ALLOW.split(/\s+/).filter(Boolean)).toEqual(["allow-scripts"]);
  });
});

describe("sandboxResizeHeight", () => {
  const msg = (height: unknown) => ({ "websidian:sandbox-height": height });

  it("reads a height out of our own message", () => {
    expect(sandboxResizeHeight(msg(300))).toBe(300);
    expect(sandboxResizeHeight(msg(300.4))).toBe(301);
  });

  it("holds it to the allowed range", () => {
    expect(sandboxResizeHeight(msg(1))).toBe(SANDBOX_MIN_HEIGHT);
    expect(sandboxResizeHeight(msg(10_000_000))).toBe(SANDBOX_MAX_HEIGHT);
  });

  it("ignores everything else on the message bus", () => {
    // The listener is on `window`, so every frame on the page reaches it —
    // an embed's own resize protocol included.
    expect(sandboxResizeHeight(null)).toBeNull();
    expect(sandboxResizeHeight("300")).toBeNull();
    expect(sandboxResizeHeight({ height: 300 })).toBeNull();
    expect(sandboxResizeHeight({ "twttr.embed": {} })).toBeNull();
    expect(sandboxResizeHeight(msg("300"))).toBeNull();
    expect(sandboxResizeHeight(msg(Number.NaN))).toBeNull();
    expect(sandboxResizeHeight(msg(Number.POSITIVE_INFINITY))).toBeNull();
  });
});

describe("buildSandboxDocument", () => {
  const doc = (html: string, dark = false) =>
    buildSandboxDocument({ html, dark, font: "serif", color: "#111" });

  it("passes the note's HTML through untouched", () => {
    // Nothing is sanitized on the way in — the frame is the containment, so
    // scripts and styles are the point rather than something to strip.
    const html = '<style>p{color:red}</style><p onclick="x()">hi</p><script>run()</script>';
    expect(doc(html)).toContain(html);
  });

  it("closes its own script tag so the note's HTML cannot swallow it", () => {
    const out = doc("<p>plain</p>");
    // The reporter runs after the note's markup, and the document ends.
    expect(out.indexOf("<p>plain</p>")).toBeLessThan(out.indexOf("websidian:sandbox-height"));
    expect(out.trimEnd().endsWith("</html>")).toBe(true);
  });

  it("measures the content, never the frame's own viewport", () => {
    // documentElement.scrollHeight is never smaller than the viewport, and the
    // viewport is whatever height the last report produced — measuring it makes
    // the frame its own input.
    const out = doc("<p>x</p>");
    expect(out).not.toContain("documentElement.scrollHeight");
    expect(out).toContain("document.body");
  });

  it("carries the theme in, since the frame cannot read it out", () => {
    expect(doc("<p>x</p>", true)).toContain("color-scheme: dark");
    expect(doc("<p>x</p>", false)).toContain("color-scheme: light");
    expect(doc("<p>x</p>")).toContain("font-family: serif");
    expect(doc("<p>x</p>")).toContain("color: #111");
  });

  it("sits on the note's paper rather than a white card", () => {
    expect(doc("<p>x</p>")).toContain("background: transparent");
  });

  it("does not scroll vertically", () => {
    // The frame is exactly as tall as its content, so there is nothing to
    // scroll to — and a frame that scrolls swallows the wheel when the
    // pointer crosses it, stopping the page under it.
    expect(doc("<p>x</p>")).toContain("overflow-y: hidden");
  });

  it("still scrolls sideways, rather than clipping content the page cannot reach", () => {
    expect(doc("<p>x</p>")).toContain("overflow-x: auto");
  });

  it("answers when the parent asks, so a missed report is not forever", () => {
    // The frame reports only when its height changes, so one sent before the
    // parent was listening would otherwise never come again — and the frame
    // would sit at the placeholder with its content cut off there.
    const out = doc("<p>x</p>");
    expect(out).toContain("websidian:sandbox-measure");
    expect(out).toContain('addEventListener("message"');
    expect(out).toContain("report(true)");
  });

  it("holds a tall document rather than cutting it at a few screens", () => {
    // A month-by-month spending dashboard came to 5,646px at phone width.
    // A ceiling below that does not shorten the note, it hides a third of it.
    expect(SANDBOX_MAX_HEIGHT).toBeGreaterThan(6000);
  });
});
