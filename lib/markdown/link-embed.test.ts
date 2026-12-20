import { describe, expect, it } from "vitest";

import {
  EMBED_FRAME_ORIGINS,
  embedProviderFor,
  embedResizeHeight,
  embedSrc,
  isEmbeddable,
} from "@/lib/markdown/link-embed";

describe("embedProviderFor", () => {
  it("plays a YouTube watch, short link and shorts URL", () => {
    for (const url of [
      "https://www.youtube.com/watch?v=dQw4w9WgXcQ",
      "https://youtu.be/dQw4w9WgXcQ",
      "https://www.youtube.com/shorts/dQw4w9WgXcQ",
      "https://m.youtube.com/watch?v=dQw4w9WgXcQ&t=30",
    ]) {
      expect(embedProviderFor(url)?.embedUrl).toBe(
        "https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ",
      );
    }
  });

  it("embeds a post from every host and path that names one", () => {
    for (const url of [
      "https://x.com/jack/status/20",
      "https://www.x.com/jack/status/20",
      "https://mobile.x.com/jack/status/20",
      "https://twitter.com/jack/status/20",
      "https://twitter.com/jack/statuses/20",
      "https://x.com/i/web/status/20",
      "https://x.com/jack/status/20/photo/1",
      "https://x.com/jack/status/20?s=20&t=abc",
    ]) {
      expect(embedProviderFor(url)).toMatchObject({
        name: "X",
        embedUrl:
          "https://platform.twitter.com/embed/Tweet.html?id=20&dnt=true",
        sizing: { kind: "auto" },
      });
    }
  });

  it("refuses an X URL that is not a post", () => {
    for (const url of [
      "https://x.com/jack",
      "https://x.com/jack/status/",
      "https://x.com/jack/status/not-a-number",
      "https://x.com/search?q=hello",
      // A handle can't be 30 characters, so this is not the shape it looks like.
      "https://x.com/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaa/status/20",
    ]) {
      expect(embedProviderFor(url)).toBeNull();
    }
  });

  it("gives a post its own storage and a video none", () => {
    expect(embedProviderFor("https://x.com/jack/status/20")?.sandbox).toContain(
      "allow-same-origin",
    );
    expect(
      embedProviderFor("https://youtu.be/dQw4w9WgXcQ")?.sandbox,
    ).not.toContain("allow-same-origin");
  });

  it("refuses a lookalike host", () => {
    expect(embedProviderFor("https://notyoutube.com/watch?v=x")).toBeNull();
    expect(
      embedProviderFor("https://youtube.com.evil.example/watch?v=x"),
    ).toBeNull();
    expect(
      embedProviderFor("https://x.com.evil.example/jack/status/20"),
    ).toBeNull();
  });

  it("refuses an id that would not be a safe path segment", () => {
    // The id is interpolated into the player path, so anything that could
    // steer the frame elsewhere has to be refused.
    expect(
      embedProviderFor("https://www.youtube.com/watch?v=../../evil"),
    ).toBeNull();
    expect(embedProviderFor("https://www.youtube.com/watch?v=a/b")).toBeNull();
    expect(embedProviderFor("https://www.youtube.com/watch")).toBeNull();
    expect(embedProviderFor("https://x.com/jack/status/20abc")).toBeNull();
  });

  it("ignores an unknown host and a non-http scheme", () => {
    expect(embedProviderFor("https://example.com/jack/status/20")).toBeNull();
    expect(embedProviderFor("javascript:alert(1)")).toBeNull();
    expect(embedProviderFor("not a url")).toBeNull();
    expect(isEmbeddable("https://example.com/video")).toBe(false);
  });

  it("only ever points a frame at a declared origin", () => {
    for (const url of [
      "https://youtu.be/dQw4w9WgXcQ",
      "https://vimeo.com/123456789",
      "https://speakerdeck.com/user/deck",
      "https://x.com/jack/status/20",
    ]) {
      const provider = embedProviderFor(url);
      expect(provider).not.toBeNull();
      expect(provider!.embedUrl.startsWith(`${provider!.frameOrigin}/`)).toBe(
        true,
      );
      // The CSP is built from this list, so a missing entry blocks the frame.
      expect(EMBED_FRAME_ORIGINS).toContain(provider!.frameOrigin);
    }
  });
});

describe("embedSrc", () => {
  it("carries the app's scheme to a provider that takes one", () => {
    const post = embedProviderFor("https://x.com/jack/status/20")!;
    expect(embedSrc(post, true)).toBe(`${post.embedUrl}&theme=dark`);
    expect(embedSrc(post, false)).toBe(`${post.embedUrl}&theme=light`);
  });

  it("leaves a provider without a theme parameter alone", () => {
    const video = embedProviderFor("https://youtu.be/dQw4w9WgXcQ")!;
    expect(embedSrc(video, true)).toBe(video.embedUrl);
  });
});

describe("embedResizeHeight", () => {
  const resize = (params: unknown) =>
    JSON.stringify({
      "twttr.embed": { method: "twttr.private.resize", params },
    });

  it("reads the height from either nesting the payload has used", () => {
    expect(
      embedResizeHeight(resize([{ data: { height: 420, width: 550 } }])),
    ).toBe(420);
    expect(embedResizeHeight(resize([{ height: 420 }]))).toBe(420);
  });

  it("accepts an already-parsed message as well as a JSON string", () => {
    expect(
      embedResizeHeight({
        "twttr.embed": {
          method: "twttr.private.resize",
          params: [{ height: 300 }],
        },
      }),
    ).toBe(300);
  });

  it("rounds a fractional height", () => {
    expect(embedResizeHeight(resize([{ height: 420.6 }]))).toBe(421);
  });

  it("refuses a height outside what a post can plausibly be", () => {
    expect(embedResizeHeight(resize([{ height: 4 }]))).toBeNull();
    expect(embedResizeHeight(resize([{ height: 99999 }]))).toBeNull();
    expect(embedResizeHeight(resize([{ height: Number.NaN }]))).toBeNull();
    expect(embedResizeHeight(resize([{ height: "420" }]))).toBeNull();
  });

  it("ignores anything that is not a resize", () => {
    expect(embedResizeHeight(resize([]))).toBeNull();
    expect(
      embedResizeHeight(
        JSON.stringify({
          "twttr.embed": {
            method: "twttr.private.other",
            params: [{ height: 420 }],
          },
        }),
      ),
    ).toBeNull();
    expect(embedResizeHeight('{"unrelated":true}')).toBeNull();
    expect(embedResizeHeight("not json")).toBeNull();
    expect(embedResizeHeight(null)).toBeNull();
    expect(embedResizeHeight(42)).toBeNull();
  });
});
