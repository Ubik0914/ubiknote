import type { Metadata } from "next";
import Link from "next/link";
import type { CSSProperties } from "react";

import { WelcomeCharacter } from "@/components/welcome/character";
import { SiteFooter } from "@/components/welcome/site-footer";
import { SITE_NAME } from "@/lib/seo/site";

const TITLE = "Your notes belong in your repo.";
const DESCRIPTION =
  "Open a GitHub repository as a Markdown workspace. Edit in the browser; every save is a commit.";

export const metadata: Metadata = {
  title: TITLE,
  description: DESCRIPTION,
  alternates: { canonical: "/welcome" },
  openGraph: {
    type: "website",
    title: `${SITE_NAME} — ${TITLE}`,
    description: DESCRIPTION,
    url: "/welcome",
  },
};

/**
 * The landing page.
 *
 * Its own visual world — plain black, with nothing behind the words —
 * rather than the app's theming, which follows whatever the reader chose for
 * their own workspace and has no business deciding what a stranger sees
 * first. So the colours here are literal rather than tokens, and the page
 * paints its own background instead of inheriting one.
 *
 * Deliberately short. The strip of features, the second call to action, the
 * header bar and the mocked-up editor were each on a landing page in this
 * repository once and were each taken off again (#273, #277, #279). What is
 * left is the sentence, three lines about what the thing does, one button,
 * and one link.
 */
export default function WelcomePage() {
  return (
    <div
      // `overflow-x-clip`, not `overflow-x-hidden`. `hidden` on one axis
      // promotes the other from `visible` to `auto`, so this div was quietly a
      // vertical scroll container — measured: `overflow-y` computed to `auto`
      // here. `clip` leaves the other axis alone, which is all this ever
      // wanted: keep anything oversized from widening the page.
      className="relative min-h-dvh w-full overflow-x-clip bg-[#0a0a0a] text-zinc-100"
    >
      {/* Black over the ground and under the words, fading once the sentence
          has resolved. See "The landing page's arrival" in globals.css. */}
      <div className="wsd-lp-curtain" aria-hidden />

      {/* Above the curtain. The whole page is one column with generous gaps
          rather than sections with their own padding, so the rhythm holds at
          every width instead of being retuned per breakpoint. */}
      <main className="relative z-10 mx-auto flex min-h-dvh w-full max-w-3xl flex-col items-center px-5 sm:px-8">
        <section className="flex min-h-[78svh] flex-col items-center justify-center pt-14 text-center">
          {/* Where an app's icon sits above its name: small, centred, and the
              first thing the headline is read under. The section's top
              padding is the room its jump needs. */}
          <div
            className="wsd-lp-in mb-6 sm:mb-8"
            style={{ "--wsd-lp-delay": "240ms" } as CSSProperties}
          >
            <WelcomeCharacter className="h-24 w-24 cursor-pointer touch-manipulation select-none overflow-visible sm:h-28 sm:w-28" />
          </div>
          <h1
            // The resting text-shadow is the last keyframe of `wsd-lp-title`
            // rather than a class: an animation that fills forwards wins over
            // the declaration anyway, so having both would only mean two
            // places to change it.
            className="wsd-lp-title text-balance font-semibold leading-[1.04] tracking-[-0.035em]"
            // clamp() rather than breakpoints: the headline is the one thing
            // on the page whose size should follow the viewport continuously,
            // and a tablet held either way lands between any two steps.
            style={{ fontSize: "clamp(2.5rem, 8.2vw, 5.25rem)" }}
          >
            Your notes belong
            <br />
            in your repo.
          </h1>

          <p
            className="wsd-lp-in mt-7 max-w-md text-pretty text-sm leading-relaxed text-zinc-300 sm:mt-8 sm:text-base"
            style={{ "--wsd-lp-delay": "760ms" } as CSSProperties}
          >
            Open a GitHub repository as a Markdown workspace.
            <br className="hidden sm:inline" /> Edit in the browser. Every save is a
            commit.
            <br className="hidden sm:inline" /> Leave whenever you like — they are
            just files.
          </p>

          <div
            className="wsd-lp-in mt-11 flex flex-col items-center gap-5 sm:mt-12"
            style={{ "--wsd-lp-delay": "920ms" } as CSSProperties}
          >
            {/* The wrapper carries the light: its two pseudo-elements are the
                rim and the bloom, and tree order is what puts one in front of
                the button and the other behind it. */}
            <span className="wsd-cta-ring">
              <Link
                href="/login"
                className="wsd-cta wsd-glass wsd-glass-lift relative rounded-full px-7 py-3 text-sm font-medium text-white transition-[background-color,box-shadow] duration-150 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-zinc-300"
              >
                Start now
              </Link>
            </span>
            <Link
              href="/docs"
              className="text-sm text-ink-quiet underline-offset-4 transition-colors hover:text-zinc-200 hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-zinc-400"
            >
              Documentation
            </Link>
          </div>
        </section>

        {/* The gap before the footer is the point of this element; it is what
            keeps the page from ending the moment the button does. */}
        <div className="flex-1" aria-hidden />

        <SiteFooter delay="1060ms" />

      </main>
    </div>
  );
}
