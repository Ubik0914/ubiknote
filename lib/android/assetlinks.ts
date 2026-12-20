// The statement that turns the Android app from "a browser in a costume" into
// the site itself.
//
// A Trusted Web Activity shows Chrome's URL bar across the top until the site
// it opens vouches for the app. The vouching is this file, served at
// /.well-known/assetlinks.json: the app's package name, plus the SHA-256
// fingerprint of the certificate it was signed with. Chrome fetches it on
// first launch, checks the running app against it, and only then hides the
// bar. Get it wrong and nothing breaks loudly — you just ship an app with a
// URL bar, which is the tell of a wrapper nobody checked.
//
// Both values come from the environment rather than the repo, because they
// belong to whoever built the APK. A fork signs with its own key; this repo
// cannot know that key, and hardcoding ours would leave every fork silently
// vouching for an app its users cannot have installed.

/** One `android_app` target, as Digital Asset Links defines it. */
export type AssetLinkStatement = {
  relation: string[];
  target: {
    namespace: "android_app";
    package_name: string;
    sha256_cert_fingerprints: string[];
  };
};

/**
 * A signing certificate's SHA-256 digest, as `keytool -list` prints it: 32
 * bytes of uppercase hex, colon-separated. Accepts the lowercase and
 * colon-less spellings too, since those are what a copy out of Play Console or
 * `apksigner` can look like, and normalises them to the one form.
 *
 * Anything else is dropped rather than passed through: a malformed entry would
 * be a statement Chrome rejects wholesale, taking the valid fingerprints
 * beside it down too.
 */
export function normalizeFingerprint(raw: string): string | null {
  const bare = raw.trim().replace(/:/g, "").toUpperCase();
  if (!/^[0-9A-F]{64}$/.test(bare)) return null;
  return (bare.match(/.{2}/g) ?? []).join(":");
}

/**
 * Parse the configured fingerprints. Comma- or whitespace-separated, because
 * there is usually more than one: with Play App Signing, the upload key you
 * hold and the app-signing key Google holds are different certificates, and
 * both have to be listed or the app is only verified for whichever of the two
 * installed it.
 */
export function parseFingerprints(configured: string | undefined): string[] {
  if (!configured) return [];
  const seen = new Set<string>();
  for (const part of configured.split(/[\s,]+/)) {
    if (!part) continue;
    const normalized = normalizeFingerprint(part);
    if (normalized) seen.add(normalized);
  }
  return [...seen];
}

/**
 * The statement list to serve, or `null` when this deployment has no Android
 * app to vouch for.
 *
 * `null` is the honest answer for an unconfigured deployment, and the route
 * turns it into a 404. The alternative — an empty `[]` — is a positive claim
 * that no app is associated, which is the same thing Chrome would conclude
 * anyway but is slower to debug: "no file" reads as "not set up yet", while
 * "empty file" reads as "set up, and deliberately excluding your app".
 */
export function assetLinks({
  packageName,
  fingerprints,
}: {
  packageName: string | undefined;
  fingerprints: string | undefined;
}): AssetLinkStatement[] | null {
  const pkg = packageName?.trim();
  // Android package names: dot-separated Java identifiers, at least two parts.
  if (!pkg || !/^[a-zA-Z][\w]*(\.[a-zA-Z][\w]*)+$/.test(pkg)) return null;
  const sha256_cert_fingerprints = parseFingerprints(fingerprints);
  if (sha256_cert_fingerprints.length === 0) return null;
  return [
    {
      // The one relation a TWA needs: let this app handle every URL on this
      // origin. It is not a grant of anything else — it says nothing about
      // credentials, and does not let the app read the site's cookies.
      relation: ["delegate_permission/common.handle_all_urls"],
      target: { namespace: "android_app", package_name: pkg, sha256_cert_fingerprints },
    },
  ];
}
