import { cookies } from "next/headers";
import { redirect } from "next/navigation";

import { auth } from "@/auth";
import { RootRedirect } from "@/components/root-redirect";
import { githubAppInstallUrl } from "@/lib/github/hosts";
import {
  LAST_BACKEND_COOKIE,
  parseLastBackend,
} from "@/lib/workspace/last-workspace";

// "/" is the app entry point, not the landing page (that lives at /welcome).
// It sends you back to whichever side you were last on — the local workspace
// or a GitHub one — and shows the landing page to someone who has never
// opened either.
//
// Which side that was is the one thing decided here rather than in the browser,
// off the cookie the shell mirrors its localStorage into (see
// lib/workspace/last-workspace.ts). Doing it on the server is what keeps "/" a
// redirect: a client-side check would have to render and hydrate first, so
// every visit would flash, and the site's root would stop being a redirect to
// the landing page and start being an empty page competing with it.
//
// The repository and note within a GitHub workspace stay a client decision —
// those names are not something to put in a cookie — so that branch still
// hands off to RootRedirect.
export default async function RootPage() {
  const last = parseLastBackend((await cookies()).get(LAST_BACKEND_COOKIE)?.value);

  // The local workspace needs no session and lives entirely in this browser;
  // /local reopens the last note there by itself.
  if (last === "local") redirect("/local");

  const session = await auth();
  if (!session) {
    // A stranger gets the landing page. It used to be the docs index, which
    // answered "how does this work" to somebody who had not yet been told
    // what it was.
    //
    // Someone last seen on the GitHub side still goes straight to signing in
    // rather than through /welcome: they have been told what it is, their
    // session has simply lapsed, and the thing they want is the way back in.
    // /welcome's own button lands there anyway, so this only saves them a
    // click — but it is the difference between being let back in and being
    // marketed to.
    redirect(last === "github" ? "/login" : "/welcome");
  }

  const appSlug = process.env.GITHUB_APP_SLUG;
  const installUrl = appSlug ? githubAppInstallUrl(appSlug) : null;

  return <RootRedirect installUrl={installUrl} />;
}
