// Which links can be shown as a live embed, and what to load for them.
//
// The note file only ever stores the original URL (in an ```embed fence). The
// player URL is derived here, at render time, from a fixed allowlist — so the
// `src` an <iframe> ends up with is always one this module constructed, never
// markup that came out of a note. That is deliberately different from letting
// `<iframe>` through the HTML sanitizer: a note still cannot introduce a frame
// of its own, and `sanitize-schema.ts` keeps stripping raw iframes as before.
//
// Adding a provider means adding a row here and nothing else — `frame-src` in
// next.config.ts reads EMBED_FRAME_ORIGINS from this file, so the CSP cannot
// fall behind the allowlist (it silently had: every embed was blocked by
// `frame-src 'none'` until the two were tied together).

/** How tall the frame should be drawn. */
export type EmbedSizing =
  /** Fixed shape: height as a percentage of width (videos, slides). */
  | { kind: "ratio"; aspectRatio: number }
  /**
   * Height decided by the content, which only the frame knows. It reports it by
   * postMessage; `minHeight` is what is shown until (or if) that arrives.
   */
  | { kind: "auto"; minHeight: number };

export type EmbedProvider = {
  /** Shown in the fallback link and as the frame's accessible title. */
  name: string;
  /** Player page to load in the frame. Built only from parts we matched. */
  embedUrl: string;
  /** Origin of {@link embedUrl}, for the CSP and for checking its messages. */
  frameOrigin: string;
  sizing: EmbedSizing;
  /**
   * Query parameter the provider reads for light/dark, when it has one. The
   * renderer sets it from the app's current theme so the embed doesn't sit in
   * the note as a white slab on a dark page.
   */
  themeParam?: string;
  /**
   * `sandbox` for the frame. The default withholds `allow-same-origin`, so the
   * frame runs in an opaque origin with no storage of its own.
   *
   * A provider whose player genuinely needs its own storage (a widget reading
   * its own cookies) opts back in. That grants the frame its *own* origin, not
   * this app's — the combination to avoid is `allow-scripts allow-same-origin`
   * on a frame that is same-origin with the parent, which an allowlisted
   * third-party player never is.
   */
  sandbox: string;
};

const DEFAULT_SANDBOX = "allow-scripts allow-presentation allow-popups";

type Matcher = {
  name: string;
  hosts: string[];
  frameOrigin: string;
  sizing: EmbedSizing;
  themeParam?: string;
  sandbox?: string;
  /** Returns the player URL, or null when the path isn't an embeddable one. */
  build: (url: URL) => string | null;
};

/** `youtube.com/watch?v=ID`, `youtu.be/ID`, `youtube.com/shorts/ID`. */
function youtubeId(url: URL): string | null {
  if (url.hostname.endsWith("youtu.be")) {
    return url.pathname.slice(1).split("/")[0] || null;
  }
  if (url.pathname === "/watch") return url.searchParams.get("v");
  const embedded = /^\/(?:embed|shorts|live)\/([^/]+)/.exec(url.pathname);
  return embedded ? embedded[1] : null;
}

// IDs go through the allowlist below before being interpolated, so a crafted
// "id" can't escape the path and point the frame somewhere else.
const SAFE_ID = /^[\w-]{1,64}$/;

/**
 * `x.com/user/status/ID` and every shape that redirects to it: the old
 * twitter.com host, the `mobile.` and `www.` prefixes, `/i/web/status/ID` (what
 * the app links to when it doesn't know the author's handle), the legacy
 * `/statuses/` spelling, and trailing segments like `/photo/1`.
 */
function tweetId(url: URL): string | null {
  const match =
    /^\/(?:i\/web|[A-Za-z0-9_]{1,20})\/status(?:es)?\/(\d{1,25})(?:\/|$)/.exec(
      url.pathname,
    );
  return match ? match[1] : null;
}

const MATCHERS: Matcher[] = [
  {
    name: "YouTube",
    hosts: [
      "youtube.com",
      "www.youtube.com",
      "m.youtube.com",
      "youtu.be",
      "www.youtu.be",
    ],
    // The -nocookie host is YouTube's own no-tracking-until-play variant.
    frameOrigin: "https://www.youtube-nocookie.com",
    sizing: { kind: "ratio", aspectRatio: 56.25 }, // 16:9
    build: (url) => {
      const id = youtubeId(url);
      if (!id || !SAFE_ID.test(id)) return null;
      return `https://www.youtube-nocookie.com/embed/${id}`;
    },
  },
  {
    name: "Vimeo",
    hosts: ["vimeo.com", "www.vimeo.com", "player.vimeo.com"],
    frameOrigin: "https://player.vimeo.com",
    sizing: { kind: "ratio", aspectRatio: 56.25 },
    build: (url) => {
      const id = /(\d{6,})/.exec(url.pathname)?.[1];
      if (!id || !SAFE_ID.test(id)) return null;
      return `https://player.vimeo.com/video/${id}`;
    },
  },
  {
    name: "SpeakerDeck",
    hosts: ["speakerdeck.com", "www.speakerdeck.com"],
    frameOrigin: "https://speakerdeck.com",
    sizing: { kind: "ratio", aspectRatio: 60 },
    build: (url) => {
      // Only the canonical /user/deck form; the player needs the deck id that
      // the page exposes, so link out rather than guess.
      return /^\/[^/]+\/[^/]+$/.test(url.pathname)
        ? `https://speakerdeck.com/player${url.pathname}`
        : null;
    },
  },
  {
    name: "X",
    hosts: [
      "x.com",
      "www.x.com",
      "mobile.x.com",
      "twitter.com",
      "www.twitter.com",
      "mobile.twitter.com",
    ],
    frameOrigin: "https://platform.twitter.com",
    // A post has no fixed shape — one line of text, a photo, a quote, a thread
    // — so it reports its own height. The floor is about the height of a short
    // post, which is what shows if the message never arrives.
    sizing: { kind: "auto", minHeight: 220 },
    themeParam: "theme",
    // The widget reads its own storage; without this it renders degraded, and
    // its messages arrive from an opaque origin that can't be checked.
    sandbox: "allow-scripts allow-same-origin allow-popups",
    build: (url) => {
      const id = tweetId(url);
      if (!id) return null;
      // `dnt=true` is X's own opt-out of personalisation for the embed — the
      // reader is looking at a note, not browsing X.
      return `https://platform.twitter.com/embed/Tweet.html?id=${id}&dnt=true`;
    },
  },
];

/** Every origin a frame may be pointed at. Read by the CSP in next.config.ts. */
export const EMBED_FRAME_ORIGINS: readonly string[] = [
  ...new Set(MATCHERS.map((m) => m.frameOrigin)),
];

/**
 * The embed for a URL, or null when nothing in the allowlist matches — in which
 * case the caller shows a plain link instead of a frame.
 */
export function embedProviderFor(rawUrl: string): EmbedProvider | null {
  let url: URL;
  try {
    url = new URL(rawUrl);
  } catch {
    return null;
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") return null;

  const host = url.hostname.toLowerCase();
  for (const matcher of MATCHERS) {
    if (!matcher.hosts.includes(host)) continue;
    const embedUrl = matcher.build(url);
    if (!embedUrl) return null;
    return {
      name: matcher.name,
      embedUrl,
      frameOrigin: matcher.frameOrigin,
      sizing: matcher.sizing,
      themeParam: matcher.themeParam,
      sandbox: matcher.sandbox ?? DEFAULT_SANDBOX,
    };
  }
  return null;
}

/** True when the URL is something {@link embedProviderFor} can play. */
export function isEmbeddable(url: string): boolean {
  return embedProviderFor(url) !== null;
}

/** The frame's src with the app's light/dark carried over, when it takes one. */
export function embedSrc(provider: EmbedProvider, dark: boolean): string {
  if (!provider.themeParam) return provider.embedUrl;
  const separator = provider.embedUrl.includes("?") ? "&" : "?";
  return `${provider.embedUrl}${separator}${provider.themeParam}=${dark ? "dark" : "light"}`;
}

// A widget reports its rendered height by postMessage. X sends the shape below
// (as a JSON string); both nestings are accepted because the payload has moved
// between them, and the alternative to being lenient is a post drawn at the
// floor height with its own scrollbar.
//
//   {"twttr.embed":{"method":"twttr.private.resize",
//                   "params":[{"data":{"height":420,"width":550}}]}}
const MIN_REPORTED_HEIGHT = 80;
const MAX_REPORTED_HEIGHT = 4000;

function heightFrom(value: unknown): number | null {
  if (typeof value !== "number" || !Number.isFinite(value)) return null;
  const height = Math.round(value);
  // A frame decides its own height, so clamp it: this ends up as a pixel value
  // in the note's layout, and nothing else limits what it could ask for.
  if (height < MIN_REPORTED_HEIGHT || height > MAX_REPORTED_HEIGHT) return null;
  return height;
}

/**
 * The height a resize message asks for, or null for anything else — including
 * the other messages these widgets send, which are not resizes.
 */
export function embedResizeHeight(data: unknown): number | null {
  let payload: unknown = data;
  if (typeof payload === "string") {
    try {
      payload = JSON.parse(payload);
    } catch {
      return null;
    }
  }
  if (typeof payload !== "object" || payload === null) return null;

  const envelope = (payload as Record<string, unknown>)["twttr.embed"];
  if (typeof envelope !== "object" || envelope === null) return null;

  const { method, params } = envelope as { method?: unknown; params?: unknown };
  if (method !== "twttr.private.resize" || !Array.isArray(params)) return null;

  const first = params[0];
  if (typeof first !== "object" || first === null) return null;

  const flat = heightFrom((first as Record<string, unknown>).height);
  if (flat !== null) return flat;

  const nested = (first as Record<string, unknown>).data;
  if (typeof nested !== "object" || nested === null) return null;
  return heightFrom((nested as Record<string, unknown>).height);
}
