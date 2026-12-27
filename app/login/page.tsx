import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import type { CSSProperties } from "react";

import { auth, signIn } from "@/auth";
import { WelcomeCharacter } from "@/components/welcome/character";
import { SiteFooter } from "@/components/welcome/site-footer";
import { ToastOnMount } from "@/components/toast-on-mount";
import { sanitizeCallbackUrl } from "@/lib/auth/callback-url";
import { getGithubAccessToken } from "@/lib/auth/token";
import { noIndex } from "@/lib/seo/site";
import { BRAND } from "@/lib/branding";

export const metadata: Metadata = {
  title: "Sign in",
  // A sign-in form has nothing to read, and every query it could rank for is
  // one the docs should answer instead.
  robots: noIndex,
};

// The single GitHub sign-in entry. There is no marketing landing page and no
// sign-in button in the docs chrome anymore; a signed-out visitor reaches
// GitHub Workspace through here (directly, or funnelled by an expired-session
// redirect). Local Workspace (/local) needs no sign-in.
export default async function LoginPage({
  searchParams,
}: PageProps<"/login">) {
  const params = await searchParams;
  const reason = Array.isArray(params.reason) ? params.reason[0] : params.reason;
  const sessionExpired = reason === "session_expired";
  // Set by Auth.js when a sign-in did not complete (see `pages` in auth.ts).
  const signInFailed = Boolean(params.error);
  // The page the user was on when their session expired. Preserved so they land
  // back there after re-authenticating instead of on the generic workspace list.
  const callbackUrl = sanitizeCallbackUrl(params.callbackUrl);

  const session = await auth();
  if (session && (await getGithubAccessToken())) {
    // "/" reopens the last-opened workspace from localStorage (see RootRedirect),
    // so a re-login lands the user back in the repo they were using.
    redirect(callbackUrl ?? "/");
  }

  // A stale session cookie can survive the proxy redirect because Auth.js only
  // clears it when the session is definitively unrecoverable. Route through a
  // dedicated handler so the cookie is deleted and the GitHub token revoked
  // before the user reaches the sign-in page.
  if (session && sessionExpired) {
    redirect(
      callbackUrl
        ? `/api/auth/signout-expired?callbackUrl=${encodeURIComponent(callbackUrl)}`
        : "/api/auth/signout-expired",
    );
  }

  // Where to send the user after sign-in (their pre-expiry page, else "/").
  const redirectTo = callbackUrl ?? "/";

  return (
    <div className="relative flex min-h-dvh w-full flex-col overflow-x-clip bg-[#0a0a0a] text-zinc-100">
      {/* No curtain and no distorting headline, though this wears the same
          plain black as the page it is reached from. Those belong to an
          arrival; this is the step after one, and somebody who pressed
          "Start now" is trying to get in rather than watch something. What is kept is the short rise, so the two pages
          are plainly the same site. */}
      {/* `max-w-sm`, back to what it was before the copy was cut. The card
          holds three lines now, and at the wider measure it was a landscape
          slab with a button marooned in the middle of it. */}
      <main className="relative z-10 mx-auto flex w-full max-w-sm flex-1 flex-col items-center justify-center px-5 py-14 sm:px-8">
        {/* A notice, so a toast, like every other in the app. */}
        {sessionExpired && <ToastOnMount variant="error" message="Your session expired. Sign in again." />}

        {signInFailed && !sessionExpired && (
          <ToastOnMount variant="error" message="Sign-in did not complete. Try again." />
        )}

        {/* The landing page's character, over the card as it is over the
            headline there: the same one, so the two pages read as one site. */}
        <div className="wsd-lp-in mb-6" style={{ "--wsd-lp-delay": "0ms" } as CSSProperties}>
          <WelcomeCharacter
            greetAtMs={700}
            className="h-20 w-20 cursor-pointer touch-manipulation select-none overflow-visible sm:h-24 sm:w-24"
          />
        </div>

        <div
          className="wsd-lp-in wsd-lp-panel wsd-glass wsd-glass-lift flex w-full flex-col items-center gap-5 rounded-2xl p-8 text-center"
          style={{ "--wsd-lp-delay": "90ms" } as CSSProperties}
        >
          {/* "Sign in", and nothing under it.
              There was a line here saying the account used is a GitHub one,
              directly above a button that says so itself. The landing page
              sets the standard this is held to: one sentence, three lines,
              one button, one link, and nothing written twice. */}
          <h1 className="text-lg font-semibold text-white">Sign in</h1>

          <form
            action={async () => {
              "use server";
              await signIn("github", { redirectTo });
            }}
            className="w-full"
          >
            {/* The same lit pill as "Start now", for the same reason it is a
                pill there: this is that button's second half. */}
            <span className="wsd-cta-ring w-full">
              <button
                type="submit"
                className="wsd-cta wsd-glass wsd-glass-lift relative flex w-full items-center justify-center gap-2 rounded-full px-7 py-3 text-sm font-medium text-white transition-[background-color,box-shadow] duration-150 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-zinc-300"
              >
                <GithubMark className="h-4 w-4" />
                Continue with GitHub
              </button>
            </span>
          </form>

          <Link
            href="/local"
            className="text-xs text-ink-quiet underline-offset-4 transition-colors hover:text-zinc-200 hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-zinc-400"
          >
            Use a local workspace instead
          </Link>
        </div>

        <Link
          href="/welcome"
          className="wsd-lp-in mt-7 text-xs text-ink-dim transition-colors hover:text-zinc-300 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-zinc-400"
          style={{ "--wsd-lp-delay": "220ms" } as CSSProperties}
        >
          {BRAND.name}
        </Link>
      </main>

      <div className="relative z-10 mx-auto w-full max-w-3xl px-5 sm:px-8">
        <SiteFooter delay="320ms" />
      </div>
    </div>
  );
}

function GithubMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} fill="currentColor" aria-hidden>
      <path d="M12 .5C5.73.5.5 5.73.5 12c0 5.08 3.29 9.39 7.86 10.91.58.11.79-.25.79-.56 0-.28-.01-1.02-.02-2-3.2.7-3.88-1.54-3.88-1.54-.52-1.33-1.28-1.69-1.28-1.69-1.05-.72.08-.71.08-.71 1.16.08 1.77 1.19 1.77 1.19 1.03 1.77 2.7 1.26 3.36.96.1-.75.4-1.26.73-1.55-2.55-.29-5.24-1.28-5.24-5.69 0-1.26.45-2.29 1.19-3.1-.12-.29-.52-1.46.11-3.05 0 0 .97-.31 3.18 1.18a11.1 11.1 0 0 1 2.9-.39c.98 0 1.97.13 2.9.39 2.2-1.49 3.17-1.18 3.17-1.18.63 1.59.23 2.76.11 3.05.74.81 1.19 1.84 1.19 3.1 0 4.42-2.69 5.39-5.25 5.68.41.36.78 1.07.78 2.16 0 1.56-.01 2.82-.01 3.2 0 .31.21.68.8.56A11.51 11.51 0 0 0 23.5 12C23.5 5.73 18.27.5 12 .5z" />
    </svg>
  );
}
