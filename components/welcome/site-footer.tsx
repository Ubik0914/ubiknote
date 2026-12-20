import Link from "next/link";
import type { CSSProperties } from "react";

import { SITE_NAME, SOURCE_URL } from "@/lib/seo/site";

/**
 * The footer the public pages on the black ground share.
 *
 * One component rather than one per page, because it was copied into the
 * second page the moment there was a second page, and the two immediately
 * disagreed about where the links sat. What it carries — what this is, the
 * terms, the source — is the same answer wherever it is asked.
 *
 * Centred, in one column. It used to push the sentence left and the links
 * right at desktop width, which is the layout of a product site with ten
 * columns of links; under a page that is itself one centred column it read as
 * a different page's footer that had wandered in.
 *
 * The rise is on the inside of the `<footer>`, never on the element itself:
 * see the note in app/welcome/page.tsx about what translating the last
 * element on a page does to the scrollbar.
 */
export function SiteFooter({ delay }: { delay?: string }) {
  return (
    <footer className="w-full border-t border-white/10 py-9 text-xs text-ink-dim sm:py-10">
      <div
        className="wsd-lp-in flex flex-col items-center gap-4 text-center"
        style={delay ? ({ "--wsd-lp-delay": delay } as CSSProperties) : undefined}
      >
        <p>{SITE_NAME} — Markdown notes in your own GitHub repository.</p>
        <nav className="flex flex-wrap items-center justify-center gap-x-5 gap-y-2">
          <Link href="/docs" className="transition-colors hover:text-zinc-300">
            Docs
          </Link>
          <Link href="/docs/terms" className="transition-colors hover:text-zinc-300">
            Terms
          </Link>
          <Link href="/contact" className="transition-colors hover:text-zinc-300">
            Contact
          </Link>
          <a
            href={SOURCE_URL}
            target="_blank"
            rel="noreferrer"
            className="transition-colors hover:text-zinc-300"
          >
            GitHub
          </a>
        </nav>
      </div>
    </footer>
  );
}
