import { readFileSync } from "node:fs";
import { join } from "node:path";

import type { NextConfig } from "next";

import { EMBED_FRAME_ORIGINS } from "./lib/markdown/link-embed";

// Content-Security-Policy for every page (issue #222, follow-up to #152).
//
// Next.js App Router hydrates through inline <script> tags, so without a
// per-request nonce infrastructure `script-src` must include 'unsafe-inline'.
// That still buys real defence in depth on top of rehype-sanitize (#221):
// injected <script src> from foreign hosts, plugins/objects, form hijacking,
// <base> pivots, cross-origin fetch/XHR exfiltration, and framing are all
// blocked. Dev builds additionally need 'unsafe-eval' (react-refresh).
//
// `img-src` deliberately allows https: — notes legitimately embed external
// images (GitHub raw/attachments, avatars); restricting to a host list would
// break them. That means a note can still reveal a reader's IP to an external
// image host, which is inherent to rendering external images at all.
const cspWith = (formAction: string, framedBy = "'none'") => [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline'${process.env.NODE_ENV === "development" ? " 'unsafe-eval'" : ""}`,
  // KaTeX/CodeMirror/styled-jsx set element styles and inject <style> tags.
  // …and Google Fonts' stylesheets, for a web font chosen in Settings → Text
  // (lib/workspace/web-fonts.ts fetches one only once it is chosen).
  "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
  "img-src 'self' data: blob: https:",
  // The font files those stylesheets point at.
  // …and blob:, for a font file a local workspace keeps in this browser.
  "font-src 'self' data: blob: https://fonts.gstatic.com",
  // The client only talks to its own API routes; GitHub is reached from the
  // server. Dev needs ws: for hot reload.
  `connect-src 'self'${process.env.NODE_ENV === "development" ? " ws:" : ""}`,
  "worker-src 'self'",
  // Only the players an ```embed fence can name (lib/markdown/link-embed.ts
  // builds every src from that allowlist, so a note cannot add a host here).
  // Read from that module rather than repeated: while these two were separate,
  // `frame-src 'none'` silently blocked every embed the app offered to make.
  // …and a PDF attachment, drawn in the browser's own viewer from this origin
  // (the asset route) or, in the local workspace, from a blob of its bytes.
  `frame-src 'self' blob: ${EMBED_FRAME_ORIGINS.join(" ")}`,
  // Audio and video attachments: the asset route, or a local blob.
  "media-src 'self' blob:",
  "object-src 'none'",
  "base-uri 'self'",
  `form-action ${formAction}`,
  `frame-ancestors ${framedBy}`,
].join("; ");

const csp = cspWith("'self'");

// A workspace split into panes shows its own pages in frames of its own
// (components/note-panes.tsx). Only these pages, and only for this origin.
const workspaceCsp = cspWith("'self'", "'self'");

// The OAuth consent screen is the one page that must hand the browser off to
// another origin. Its form posts same-origin (to /oauth/authorize/decision),
// but that route answers with a 303 to the OAuth client's registered
// redirect_uri — and browsers apply `form-action` to every hop of a form
// submission's redirect chain, so `'self'` alone blocks the very handoff the
// page exists to perform (Chrome reports it as "Sending form data to
// <same-origin URL> violates form-action 'self'", naming the form's action
// rather than the redirect that was actually refused).
//
// Widened only here. What keeps the authorization code from going somewhere
// it shouldn't is not this header — it is the exact string match against the
// redirect_uris sealed into the client_id, checked server-side in the decision
// route before any redirect is issued. CSP cannot know that per-client list;
// it can only get in the way of it.
//
// `https:` alone was not enough, and the gap was the whole point of the page.
// An MCP client that is a program on someone's own machine — Claude Desktop,
// an editor extension, a CLI — has no https address to be sent back to, so it
// listens on the loopback interface and registers `http://127.0.0.1:<port>/…`
// as its redirect_uri. That is what RFC 8252 tells a native client to do, and
// it is plain http by necessity: there is no certificate for 127.0.0.1.
// Under `'self' https:` the browser refused the handoff and the page simply
// did nothing when Allow was pressed — no error on screen, nothing in the
// flow, just a button that appeared not to work. Measured: a loopback client
// never reached its callback; with the loopback sources below it receives its
// code.
//
// Only the loopback addresses, and only on this one page. `localhost` is
// included alongside the literal IPs because clients register it even though
// the RFC prefers the IP.
const consentCsp = cspWith(
  "'self' https: http://127.0.0.1:* http://[::1]:* http://localhost:*",
);

/** What every page is sent with. */
const pageHeaders = (policy: string, frameOptions: "DENY" | "SAMEORIGIN") => [
  // Ask for the one client hint this app uses: the OS light/dark
  // setting, so app/manifest.ts can hand an installed app a splash
  // screen in the right colour instead of white at every launch.
  // `Critical-CH` makes the browser retry the first navigation with
  // the hint attached, so it is right from the very first visit
  // rather than from the second.
  { key: "Accept-CH", value: "Sec-CH-Prefers-Color-Scheme" },
  { key: "Critical-CH", value: "Sec-CH-Prefers-Color-Scheme" },
  // Full CSP (see `csp` above). X-Frame-Options doubles the
  // frame-ancestors directive for older-browser coverage.
  { key: "Content-Security-Policy", value: policy },
  { key: "X-Frame-Options", value: frameOptions },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  // Pin browsers to HTTPS. Ignored on plain-HTTP responses (local
  // dev), so it's safe to send unconditionally.
  {
    key: "Strict-Transport-Security",
    value: "max-age=31536000; includeSubDomains",
  },
  // Nothing here asks for a device. The camera was open to this origin
  // for the book-barcode scanner; that feature is gone, so the policy
  // goes back to denying all three — `camera=()` denies it to the page
  // itself, not merely to embeds.
  {
    key: "Permissions-Policy",
    value: "camera=(), microphone=(), geolocation=()",
  },
];

/** The release this build is: package.json's version (see docs/changelog.md). */
const APP_VERSION: string = (() => {
  try {
    return JSON.parse(readFileSync(join(process.cwd(), "package.json"), "utf8")).version ?? "";
  } catch {
    return "";
  }
})();

/** Pages that moved to the new host; see `redirects` below. */
const OLD_HOST_PAGES = [
  "/",
  "/welcome",
  "/login",
  "/contact",
  "/import",
  "/n-back",
  "/docs/:path*",
  "/p/:path*",
  "/vault/:path*",
  "/workspaces",
  "/workspace/:path*",
];

const nextConfig: NextConfig = {
  // Let `next dev` / `next build` interrupt an agent when the installed Next
  // version carries a published security advisory — which is how 16.4.0 → 16.4.5
  // got noticed here at all. "security" is the narrowest of the four settings:
  // it says nothing about stable releases or Future Defaults, only about
  // advisories, so it cannot turn into a standing nudge to chase versions.
  experimental: {
    agentUpgrade: "security",
  },

  // Build/deploy stamp, baked in when the app is built. Vercel rebuilds on every
  // push to the deployed branch, so this changes on each deploy — the docs
  // footer shows it so you can watch for it to update and know the new version
  // is live. `VERCEL_GIT_COMMIT_SHA` identifies which commit that deploy is.
  env: {
    // The release this build is (package.json; see docs/changelog.md).
    NEXT_PUBLIC_APP_VERSION: APP_VERSION,
    NEXT_PUBLIC_BUILD_TIME: new Date().toISOString(),
    NEXT_PUBLIC_COMMIT_SHA: process.env.VERCEL_GIT_COMMIT_SHA ?? "",
  },

  // `lib/axisnote/config.ts` reads `.axisnote` from the filesystem at request
  // time. Next's output file tracer can't follow the `process.cwd()`-relative
  // path, so include the directory explicitly to make sure the config and CSS
  // theme manifests ship in the serverless bundle (otherwise the loaders would
  // silently fall back to defaults in production).
  outputFileTracingIncludes: {
    "/**": [".axisnote/**", ".websidian/**"],
  },

  // "Vault" became "Workspace" and the routes moved with it. Every bookmark,
  // shared link and open tab still points at the old paths, and so does a
  // service worker still serving a cached client, so keep them working.
  //
  // 308 rather than 301/302: it is the only permanent redirect that preserves
  // the method and body, which the `/api/*` entries need — a cached client
  // POSTing to /api/vault/tasks must arrive as a POST, not be silently
  // downgraded to a GET.
  async redirects() {
    return [
      // The hosted app's address before it moved to note.ubikgear.com. Pages
      // only, listed one by one: MCP clients connected to the old address go
      // on calling /api/mcp and /oauth/token there, and a redirect to another
      // host would drop their Authorization header.
      //
      // /local stays as well, and so does "/" for a browser last seen there:
      // that workspace is stored per address, so its notes can only be opened
      // from the old one. Not permanent, so it can be taken back.
      ...OLD_HOST_PAGES.map((source) => ({
        source,
        has: [{ type: "host" as const, value: "axisnote.vercel.app" }],
        ...(source === "/"
          ? { missing: [{ type: "cookie" as const, key: "wsd-last-backend", value: "local" }] }
          : {}),
        destination: `https://note.ubikgear.com${source}`,
        permanent: false,
      })),
      // An address that stops short of a workspace: "/" opens the last one.
      { source: "/workspaces", destination: "/", permanent: false },
      { source: "/workspace", destination: "/", permanent: false },
      { source: "/workspace/:owner", destination: "/", permanent: false },
      { source: "/vaults", destination: "/", permanent: false },
      { source: "/vault/:path*", destination: "/workspace/:path*", permanent: true },
      { source: "/api/vault/:path*", destination: "/api/workspace/:path*", permanent: true },
      {
        source: "/api/github/vault-settings",
        destination: "/api/github/workspace-settings",
        permanent: true,
      },
      { source: "/docs/local-vault", destination: "/docs/getting-started#ローカルでの導入", permanent: true },
      // "書き味と表示" was folded into the cheat sheet, which keeps its
      // section headings, so a link to one of them still lands on it.
      { source: "/docs/rendering", destination: "/docs/markdown-cheatsheet", permanent: true },
      // Pages merged into one page each (#982): the old address opens the
      // section it became.
      { source: "/docs/files-move", destination: "/docs/files-tree#操作", permanent: true },
      { source: "/docs/files-drop", destination: "/docs/files-tree#ファイルの追加", permanent: true },
      { source: "/docs/folder-meta", destination: "/docs/files-tree#非表示のファイル", permanent: true },
      { source: "/docs/search-fulltext", destination: "/docs/search-palette", permanent: true },
      { source: "/docs/capture-overview", destination: "/docs/capture-url#取り込み方法一覧", permanent: true },
      { source: "/docs/custom-themes", destination: "/docs/themes#カスタムテーマ", permanent: true },
      { source: "/docs/pwa-android", destination: "/docs/mobile-ui#ホーム画面への追加", permanent: true },
      { source: "/docs/github-backend", destination: "/docs/architecture#保存とコミットのしくみ", permanent: true },
      { source: "/docs/data", destination: "/docs/security#データの扱い", permanent: true },
      { source: "/docs/capture-url-address", destination: "/docs/capture-url#アドレスでの取り込み", permanent: true },
      { source: "/docs/ip", destination: "/docs/terms#第9条-ライセンスと権利", permanent: true },
      // The 2026-12-19 docs redesign folded these pages into others.
      { source: "/docs/local-workspace", destination: "/docs/getting-started#ローカルでの導入", permanent: true },
      { source: "/docs/comments", destination: "/docs/collaboration#コメント", permanent: true },
      { source: "/docs/database-views", destination: "/docs/note-types", permanent: true },
      { source: "/docs/dataview", destination: "/docs", permanent: true },
      { source: "/docs/daily-note", destination: "/docs", permanent: true },
      { source: "/docs/capture-media", destination: "/docs/capture-url#画像音声動画pdf", permanent: true },
      { source: "/docs/export", destination: "/docs/publish#出力", permanent: true },
      { source: "/docs/beta", destination: "/docs/settings", permanent: true },
      { source: "/docs/graph", destination: "/docs", permanent: true },
      // The documentation of every UBIK GEAR service is read at
      // docs.ubikgear.com (Ubik0914/ubikgear.docs), so the hosted app sends
      // /docs there. Only on its own host: a self-hosted copy and a preview
      // deployment keep serving the docs they were built with. Last, so the
      // renames above still resolve first. Not permanent, so a browser does
      // not go on sending readers there if that site has to be taken down.
      {
        source: "/docs/:path*",
        has: [{ type: "host", value: "note.ubikgear.com" }],
        destination: "https://docs.ubikgear.com/note/:path*",
        permanent: false,
      },
    ];
  },

  /**
   * A note's address is `/workspace/note/<owner>/<repo>/<path>` — the `note`
   * marker in front of the workspace rather than buried after it, so every
   * note in the app sits under one `…/note/` prefix that does not depend on
   * whose workspace it is (the local workspace's `/local/note/...` already
   * read that way).
   *
   * A rewrite rather than moving the folder, and the reason is the layout.
   * `app/workspace/[owner]/[repo]/layout.tsx` is the whole shell — sidebar,
   * file tree, command palette — and layouts persist across navigations only
   * within their own subtree. A route at `app/workspace/note/...` would be a
   * different subtree, so every step from the file tree into a note would
   * unmount and rebuild the shell, losing its scroll, its open folders and a
   * GitHub round trip's worth of work. The rewrite changes the address and
   * nothing else: the route tree, and therefore the shell, stay as they are.
   *
   * `beforeFiles`, so the new shape wins outright. The only URL both shapes
   * could claim is a workspace whose *owner* is literally named `note`; its
   * old-style links would be read as new-style ones. GitHub logins being what
   * they are, that is a trade worth making for an unambiguous rule.
   *
   * Old links are not redirected, deliberately: the old path is this
   * rewrite's own destination, so a redirect on it would be a loop. They
   * keep working exactly as before instead, and `noteHrefPrefix` in
   * lib/workspace/workspace-ref.ts knows both prefixes so the file tree still
   * highlights the open note on one.
   */
  async rewrites() {
    return {
      beforeFiles: [
        {
          source: "/workspace/note/:owner/:repo/:path*",
          destination: "/workspace/:owner/:repo/note/:path*",
        },
      ],
      afterFiles: [],
      fallback: [],
    };
  },

  // Baseline security headers (see #152). The app performs one-click GitHub
  // commits, so it must never be embeddable in a frame (clickjacking). All of
  // these affect response headers only — no rendering or UX change.
  async headers() {
    return [
      {
        // The manifest is the one response whose body depends on that hint, so
        // it is the one response that varies by it — `Vary` on everything
        // would split every CDN cache entry in two for a header almost
        // nothing reads.
        source: "/manifest.webmanifest",
        headers: [{ key: "Vary", value: "Sec-CH-Prefers-Color-Scheme" }],
      },
      {
        // The consent screen, with the widened form-action (see `consentCsp`).
        // Matching rules all apply, so this path is excluded from the general
        // rule below rather than merely listed first — two Content-Security-
        // Policy headers on one response are enforced as their intersection,
        // which would leave the strict form-action in force anyway.
        source: "/oauth/authorize",
        headers: [
          { key: "Content-Security-Policy", value: consentCsp },
          { key: "X-Frame-Options", value: "DENY" },
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          {
            key: "Strict-Transport-Security",
            value: "max-age=31536000; includeSubDomains",
          },
          { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
        ],
      },
      {
        // The attachment proxy sets its own framing and CSP per file type
        // (app/api/github/asset/route.ts) — a PDF has to be framable by this
        // origin — so the page-wide rule below leaves it out: two CSP
        // headers on one response are enforced as their intersection, and
        // the page's `frame-ancestors 'none'` would win.
        source: "/api/github/asset",
        headers: [
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          {
            key: "Strict-Transport-Security",
            value: "max-age=31536000; includeSubDomains",
          },
        ],
      },
      {
        source: "/:path((?!oauth/authorize$|api/github/asset$|local$|local/|workspace$|workspace/).*)",
        headers: pageHeaders(csp, "DENY"),
      },
      ...["/local/:path*", "/workspace/:path*"].map((source) => ({
        source,
        headers: pageHeaders(workspaceCsp, "SAMEORIGIN"),
      })),
      {
        // The service worker must always be revalidated so clients pick up a
        // new version promptly instead of running a stale cached copy.
        source: "/sw.js",
        headers: [
          {
            key: "Content-Type",
            value: "application/javascript; charset=utf-8",
          },
          {
            key: "Cache-Control",
            value: "no-cache, no-store, must-revalidate",
          },
        ],
      },
    ];
  },
};

export default nextConfig;
