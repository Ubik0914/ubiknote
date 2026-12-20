// UbikNote service worker — installability, and the app without a network.
//
// What it keeps:
//   - Shell pages (SHELL_CACHE): `/offline`; `/local/offline` — one saved
//     page that draws any /local address in the browser
//     (components/local/local-offline-route.tsx). The local workspace's notes
//     are already on this device, so that one page plus the files it loads is
//     the whole workspace; and `/offline/workspace`, which reads a GitHub
//     workspace from the notes the search index keeps on this device
//     (components/offline-workspace.tsx). Neither carries anyone's notes.
//   - Build files (STATIC_CACHE): `/_next/static/*`, icons, the manifest. They
//     are content-hashed, so a saved copy never goes stale; this cache outlives
//     a version bump so a deploy does not throw away a working offline app.
//
// What it does with requests:
//   - Navigations: the network first, always. Only when that fails does a
//     saved page answer: the local shell for any /local address, the
//     workspace reader for any /workspace address, the `/offline` page for
//     anything else (it forwards "/" to the workspace you
//     were last in).
//   - The app's own page data requests (React Server Component payloads, sent
//     for in-app navigation): network, and when that fails a plain error, which
//     makes Next.js fall back to a full page load — and that is a navigation,
//     answered as above.
//   - Build files: from the cache, refreshed in the background.
//   - Everything else, and every `/api/*` request, goes to the network
//     untouched: the app's GitHub reads and writes are never served stale.
//
// Bump VERSION to replace the shell pages on the next activation.
const VERSION = "axisnote-v8";
const SHELL_CACHE = `${VERSION}-shell`;
const STATIC_CACHE = "axisnote-static";
const OFFLINE_URL = "/offline";
const LOCAL_SHELL_URL = "/local/offline";
const WORKSPACE_SHELL_URL = "/offline/workspace";
const SHELLS = [OFFLINE_URL, LOCAL_SHELL_URL, WORKSPACE_SHELL_URL];

const PRECACHE_STATIC = [
  "/manifest.webmanifest",
  "/icon-192.png",
  "/icon-512.png",
];

// Past this many saved build files, the ones no shell page uses are dropped.
// Old deploys' chunks would otherwise pile up for good.
const STATIC_LIMIT = 800;
// How often a shell page is fetched again while the app is used online, so
// the saved one follows deploys (a page from an old build would open the
// store with old code).
const REFRESH_EVERY_MS = 5 * 60 * 1000;
const lastRefresh = new Map();

self.addEventListener("install", (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(STATIC_CACHE);
      // Don't fail the whole install if one optional asset 404s.
      await Promise.allSettled(PRECACHE_STATIC.map((url) => cache.add(url)));
      await Promise.allSettled(SHELLS.map((url) => refreshShell(url)));
      await self.skipWaiting();
    })(),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      const keep = new Set([SHELL_CACHE, STATIC_CACHE]);
      const keys = await caches.keys();
      await Promise.all(keys.filter((k) => !keep.has(k)).map((k) => caches.delete(k)));
      await self.clients.claim();
    })(),
  );
});

function isStaticAsset(url) {
  return (
    url.pathname.startsWith("/_next/static/") ||
    url.pathname.startsWith("/icon-") ||
    url.pathname === "/manifest.webmanifest" ||
    url.pathname === "/favicon.ico"
  );
}

function isLocal(url) {
  return url.pathname === "/local" || url.pathname.startsWith("/local/");
}

function isWorkspace(url) {
  return url.pathname.startsWith("/workspace/");
}

function isRscRequest(request, url) {
  return request.headers.get("RSC") === "1" || url.searchParams.has("_rsc");
}

/** Every build file a page or stylesheet names. */
function assetUrls(text) {
  const found = new Set();
  for (const m of text.matchAll(/\/_next\/static\/[^"'\s\\)<>]+/g)) found.add(m[0]);
  return [...found];
}

/** Saves `urls` that are not saved yet, and the fonts their stylesheets name. */
async function saveAssets(urls) {
  const cache = await caches.open(STATIC_CACHE);
  await Promise.allSettled(
    urls.map(async (url) => {
      if (await cache.match(url)) return;
      const res = await fetch(url);
      if (!res.ok) return;
      if (url.endsWith(".css")) {
        const css = await res.clone().text();
        await saveAssets(assetUrls(css));
      }
      await cache.put(url, res);
    }),
  );
}

/**
 * Fetches a shell page again, saves it, and saves every build file it loads,
 * so that the page can be opened with no network at all.
 */
async function refreshShell(url) {
  lastRefresh.set(url, Date.now());
  const res = await fetch(url, { cache: "no-store" });
  if (!res.ok || !(res.headers.get("content-type") || "").includes("text/html")) return;
  const html = await res.clone().text();
  const assets = assetUrls(html);
  await saveAssets(assets);
  const cache = await caches.open(SHELL_CACHE);
  await cache.put(url, res);
  await pruneStatic();
}

function refreshSoon(url) {
  const last = lastRefresh.get(url) || 0;
  if (Date.now() - last < REFRESH_EVERY_MS) return Promise.resolve();
  return refreshShell(url).catch(() => {});
}

/** Over the limit, drops the build files no saved shell page uses. */
async function pruneStatic() {
  const cache = await caches.open(STATIC_CACHE);
  const keys = await cache.keys();
  if (keys.length <= STATIC_LIMIT) return;
  const shells = await caches.open(SHELL_CACHE);
  const used = new Set(PRECACHE_STATIC);
  for (const url of SHELLS) {
    const page = await shells.match(url);
    if (!page) continue;
    for (const a of assetUrls(await page.text())) used.add(a);
  }
  // Stylesheets name their fonts; keep those too.
  for (const key of keys) {
    const path = new URL(key.url).pathname;
    if (!used.has(path) || !path.endsWith(".css")) continue;
    const css = await cache.match(key);
    if (css) for (const a of assetUrls(await css.text())) used.add(a);
  }
  await Promise.all(
    keys
      .filter((key) => !used.has(new URL(key.url).pathname))
      .map((key) => cache.delete(key)),
  );
}

async function offlinePage(url) {
  const cache = await caches.open(SHELL_CACHE);
  const shellUrl = isLocal(url) ? LOCAL_SHELL_URL : isWorkspace(url) ? WORKSPACE_SHELL_URL : null;
  if (shellUrl) {
    const shell = await cache.match(shellUrl);
    if (shell) return shell;
  }
  return (await cache.match(OFFLINE_URL)) || Response.error();
}

self.addEventListener("fetch", (event) => {
  const { request } = event;

  // Only handle GET; never interfere with POST/PATCH/etc. (GitHub writes).
  if (request.method !== "GET") return;

  const url = new URL(request.url);

  // Same-origin only; leave cross-origin (avatars, GitHub API) to the network.
  if (url.origin !== self.location.origin) return;

  // Never cache API traffic — always hit the network.
  if (url.pathname.startsWith("/api/")) return;

  if (request.mode === "navigate") {
    event.respondWith(
      (async () => {
        try {
          const fresh = await fetch(request);
          // Using the local workspace online is when its saved page is worth
          // bringing up to date.
          if (fresh.ok && isLocal(url)) event.waitUntil(refreshSoon(LOCAL_SHELL_URL));
          if (fresh.ok && isWorkspace(url)) event.waitUntil(refreshSoon(WORKSPACE_SHELL_URL));
          return fresh;
        } catch {
          return offlinePage(url);
        }
      })(),
    );
    return;
  }

  // In-app navigation's page data. Without a network, answer with an error
  // straight away rather than leaving the request to fail on its own: Next.js
  // then loads the address as a page, which the navigation branch above
  // answers from the saved shell.
  if (isRscRequest(request, url)) {
    event.respondWith(
      fetch(request).catch(
        () => new Response("offline", { status: 503, headers: { "content-type": "text/plain" } }),
      ),
    );
    return;
  }

  // Static assets: cache-first, refreshing the cache in the background.
  if (isStaticAsset(url)) {
    event.respondWith(
      (async () => {
        const cache = await caches.open(STATIC_CACHE);
        const cached = await cache.match(request, { ignoreSearch: true });
        const network = fetch(request)
          .then((res) => {
            if (res && res.ok) cache.put(request, res.clone());
            return res;
          })
          .catch(() => undefined);
        if (cached) {
          // A hashed build file never changes under its name; only the
          // unhashed ones (manifest, icons) are worth fetching again.
          if (!url.pathname.startsWith("/_next/static/")) event.waitUntil(network);
          return cached;
        }
        return (await network) || Response.error();
      })(),
    );
  }
});

// A reminder's notification (components/reminder-scheduler.tsx): a tap opens
// the note it was written in — in a window of the app that is already open,
// when there is one, rather than a second copy of it.
self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const url = event.notification.data && event.notification.data.url;
  if (!url) return;
  event.waitUntil(
    (async () => {
      const wins = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
      for (const win of wins) {
        if (new URL(win.url).origin === self.location.origin && "focus" in win) {
          await win.focus();
          if ("navigate" in win) await win.navigate(url);
          return;
        }
      }
      await self.clients.openWindow(url);
    })(),
  );
});
