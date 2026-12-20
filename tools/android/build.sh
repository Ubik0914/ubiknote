#!/usr/bin/env bash
# Build the Android APK from the checked-in TWA manifest.
#
# Run this on a machine with network access to Google's servers — Bubblewrap
# downloads a JDK and the Android SDK on first run, and the Gradle build pulls
# androidx from Google's Maven. None of that is reachable from the CI sandbox
# this repo's agent runs in, which is why the APK is not built there.
#
# Output: ./app-release-signed.apk (and app-release-bundle.aab for Play).
set -euo pipefail

cd "$(dirname "$0")"

KEYSTORE="android.keystore"
ALIAS="websidian"
SKIP_VERSION_BUMP=""

for arg in "$@"; do
  case "$arg" in
    --no-version-bump) SKIP_VERSION_BUMP=1 ;;
    *) echo "Unknown option: $arg" >&2; exit 2 ;;
  esac
done

if ! command -v keytool >/dev/null 2>&1; then
  echo "keytool not found — install a JDK (17 or newer) and try again." >&2
  exit 1
fi

# The keystore is the app's identity. Android has no way to update an app
# signed with a different key than the one already installed, and Play has no
# way to accept one, so losing this file means the app can never be updated —
# only republished under a new package name. Back it up somewhere you would
# also keep a password.
if [ ! -f "$KEYSTORE" ]; then
  echo "No $KEYSTORE yet — creating one."
  echo "Remember the passwords you set here. There is no recovery."
  keytool -genkeypair \
    -v \
    -keystore "$KEYSTORE" \
    -alias "$ALIAS" \
    -keyalg RSA \
    -keysize 2048 \
    -validity 10000
fi

# `update` regenerates the Gradle project from twa-manifest.json — the manifest
# is what this repo tracks, the project around it is build output.
#
# The version bumps by default, and the bump lands in twa-manifest.json, so the
# repo records which build is out there. Play rejects an upload whose
# versionCode it has already seen, and a device refuses to install an APK over
# an equal-or-newer one, so a build that did not bump is a build you cannot
# ship. Pass --no-version-bump for a throwaway build you are only sideloading
# onto your own phone.
npx --yes @bubblewrap/cli update ${SKIP_VERSION_BUMP:+--skipVersionUpgrade}
npx --yes @bubblewrap/cli build

echo
echo "Built: $(pwd)/app-release-signed.apk"
echo
echo "The site has to vouch for this app or it launches with a URL bar."
echo "Set these two on the deployment, from the SHA-256 below:"
echo "  ANDROID_PACKAGE_NAME=$(node -p "require('./twa-manifest.json').packageId")"
echo "  ANDROID_CERT_FINGERPRINTS=<the SHA-256 line>"
echo
keytool -list -v -keystore "$KEYSTORE" -alias "$ALIAS" | grep -i "SHA256:" || true
