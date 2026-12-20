# The Android app

An APK that opens this site full-screen, with no browser chrome, as a Trusted
Web Activity. It is not a WebView wrapper: the page runs in the user's Chrome,
so it keeps the same engine, the same storage, and the same signed-in session
as the browser. The app is a launcher icon, a package name, and a claim that
this site vouches for it.

What that buys over "add to home screen": an entry in the app drawer and the
share sheet, an APK you can sideload or put on Play, and an install that
survives a browser data clear. What it does not buy is any new capability —
there is no native code here to add one.

## The UI is not in the APK

None of the interface ships inside the app. The APK holds a package name, an
icon, a splash screen and a URL; everything the user actually looks at is
fetched from the Next.js deployment at launch, the same as opening the site in
a tab. So a UI change reaches every installed app the moment Vercel finishes
deploying — no rebuild, no upload, no review, nothing for the user to update.

That covers essentially all of the work: components, styling, themes, routes,
Markdown rendering, editor behaviour, the MCP surface, API routes, fixes.

The service worker does not get in the way of this, which is the part worth
checking rather than assuming. `public/sw.js` serves navigations
**network-first** — online, the launch always takes the freshly deployed HTML,
and the cache is a fallback for when there is no network. The only cache-first
entries are `/_next/static/` (content-hashed, so a deploy changes the
filenames and there is nothing stale to serve) and the icons and manifest,
which revalidate in the background.

### What does need a new APK

A short and closed list — and every item is a decision, not a change you drift
into:

| Change | Why it is baked in |
| --- | --- |
| The launcher icon | An Android drawable, scaled at build time |
| The splash screen colour or image | Same |
| The app name under the icon | An Android string resource |
| Portrait/landscape, or standalone/fullscreen | Declared in the Android manifest |
| Long-press launcher shortcuts | Declared in the Android manifest |
| **The domain the app opens** | `host` in `twa-manifest.json` |
| The package name | Permanent after the first Play release |

**The domain is the one to settle before the first release.** The app is built
against `websidian-md.vercel.app`. Moving to a custom domain later means a new
APK for everyone, and — because Digital Asset Links are per-origin — a window
where already-installed apps show a URL bar. If a custom domain is ever likely,
point the deployment at it first and build against that.

Changing the icon, colours, name or orientation means editing
`app/manifest.ts`, mirroring it into `twa-manifest.json`, and rebuilding. The
rest of the app never does.

## Build it

```sh
tools/android/build.sh                    # bumps the version, ready to ship
tools/android/build.sh --no-version-bump  # throwaway build for your own phone
```

The version bump lands in `twa-manifest.json`, so the repo records which build
is out. Play rejects an upload whose `versionCode` it has seen before, and a
device refuses an APK that isn't newer than the installed one, so a build that
didn't bump is a build you can't ship.

Needs a JDK (17+) and network access to Google's servers: Bubblewrap fetches
the Android SDK on first run, and Gradle pulls androidx from Google's Maven.
That is the one part that cannot happen in this repo's agent sandbox, whose
network policy denies `dl.google.com` — so the APK is built on a real machine,
not in CI.

The script creates `android.keystore` on first run if there isn't one, then
regenerates the Gradle project from `twa-manifest.json` and builds. Output:

- `app-release-signed.apk` — sideload this, or `adb install` it.
- `app-release-bundle.aab` — what Play takes.

## Then make the URL bar go away

A TWA shows Chrome's address bar until the site confirms the app is really
its own. Run the build, take the `SHA256:` line it prints, and set two
variables on the deployment:

```
ANDROID_PACKAGE_NAME=app.websidian.twa
ANDROID_CERT_FINGERPRINTS=AB:CD:...:EF
```

The app serves them at `/.well-known/assetlinks.json` (see
`lib/android/assetlinks.ts`), which is what Chrome checks on first launch.
Until both are set that path 404s and the app runs with a URL bar — it works,
it just looks like a wrapper.

**Publishing to Play adds a second fingerprint.** Play re-signs the app with a
key Google holds, so the certificate users install is not the one you built
with. Put both in `ANDROID_CERT_FINGERPRINTS`, comma-separated: the upload key
from your keystore, and the app-signing key from Play Console → Setup → App
integrity. List only one and verification fails for whichever half of your
users installed the other.

Chrome caches the statement, so a wrong fingerprint is a wrong fingerprint for
up to an hour after you fix it.

## Before the first Play release, decide the package name

`packageId` in `twa-manifest.json` is `app.websidian.twa`. Change it now if you
want something else — a Play listing's package name is permanent, and a
different one is a different app with a different listing, different reviews
and no upgrade path for anyone who installed the first. For a sideloaded APK it
matters only in that it must not collide with another app on the device.

## Keep the keystore

`android.keystore` is gitignored, and that is not an oversight to fix. It is
the app's identity: Android refuses an update signed with a different key, and
so does Play. Lose it and the app can never be updated — only republished under
a new package name, as a new app. Back it up where you would keep a password,
not where you keep build output.

## What's tracked here and what isn't

`twa-manifest.json` is the source of truth and the only substantial file in
this directory. Everything Bubblewrap generates around it — the Gradle project,
the wrapper, the icons it scales — is build output and is gitignored, so the
APK is reproducible from the manifest rather than from whatever state someone's
working copy was in.

Colours, name, icons and orientation are copied from the web manifest
(`app/manifest.ts`) and should be changed there first, then mirrored here.
`themeColorDark` / `navigationColorDark` match the app's dark background
(`#09090b`), so the system bars are right before the page has painted anything.
