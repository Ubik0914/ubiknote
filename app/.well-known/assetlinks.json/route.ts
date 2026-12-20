import { assetLinks } from "@/lib/android/assetlinks";

// /.well-known/assetlinks.json — what the Android app (tools/android) is
// verified against. See lib/android/assetlinks.ts for what the statement says
// and why the values come from the environment.
//
// A route handler rather than a file in public/ so a fork can serve its own
// app's fingerprint by setting two environment variables, with no fork of this
// file. `.well-known` as a route folder is a Next 16 convention (see
// node_modules/next/dist/docs/01-app/02-guides/backend-for-frontend.md).
//
// Public by construction: proxy.ts's matcher covers /workspace, /workspaces,
// /oauth and /api/github only, so nothing here is behind a session. That is
// required — Chrome fetches this with no cookies, and a redirect to /login
// would read to it as "this site does not vouch for that app".

// Read at request time, not baked in at build. Setting the two variables is
// the last step of shipping the app, and it is usually done on the hosting
// dashboard after the deploy that introduced them — a statically rendered 404
// would survive that change until someone thought to rebuild. The response is
// cacheable either way, so this costs nothing at the edge.
export const dynamic = "force-dynamic";

export function GET() {
  const links = assetLinks({
    packageName: process.env.ANDROID_PACKAGE_NAME,
    fingerprints: process.env.ANDROID_CERT_FINGERPRINTS,
  });
  if (!links) {
    return new Response("Not found", { status: 404 });
  }
  return Response.json(links, {
    headers: {
      // Chrome caches the statement; a wrong one that is cached for a day is a
      // day of URL bar. Short enough to fix a typo the same afternoon, long
      // enough that this isn't fetched on every launch.
      "Cache-Control": "public, max-age=3600",
    },
  });
}
