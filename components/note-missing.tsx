"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";

import { NoteSkeleton } from "@/components/skeletons";
import { MISSING_PARAM } from "@/lib/workspace/missing-note";
import { wroteWithin } from "@/lib/workspace/tree-settle";

/** How long after a commit a missing note may still be GitHub catching up. */
const JUST_WROTE_MS = 15_000;
/** Asked again this often, this many times, before giving up on it. */
const RETRY_MS = 1_500;
const RETRIES = 6;

/**
 * A note, canvas or file that is not there: back to the workspace's home,
 * which says what was not found (components/home/home-screen.tsx).
 *
 * Not at once after a commit, though. GitHub serves reads from replicas, so a
 * note created a moment ago can answer 404 for a second or two; sending its
 * author home then would take them away from the note they just wrote. Within
 * a few seconds of a write the page is asked again a few times first, and only
 * a note still missing after that goes home.
 */
export function NoteMissing({ homeHref, path }: { homeHref: string; path: string }) {
  const router = useRouter();
  useEffect(() => {
    const goHome = () =>
      router.replace(`${homeHref}?${MISSING_PARAM}=${encodeURIComponent(path)}`);
    if (!wroteWithin(JUST_WROTE_MS)) {
      goHome();
      return;
    }
    let tries = 0;
    const timer = window.setInterval(() => {
      tries += 1;
      if (tries > RETRIES) {
        window.clearInterval(timer);
        goHome();
        return;
      }
      router.refresh();
    }, RETRY_MS);
    return () => window.clearInterval(timer);
  }, [router, homeHref, path]);

  return (
    <main className="flex min-h-0 flex-1 flex-col overflow-hidden">
      <NoteSkeleton />
    </main>
  );
}
