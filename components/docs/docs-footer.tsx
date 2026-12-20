// Docs footer showing the build/deploy timestamp. The stamp is baked in at
// build time (see `env` in next.config.ts); because Vercel rebuilds on every
// deploy, watching this value update tells you the new version is live.

import Link from "next/link";

import { BRAND } from "@/lib/branding";

const BUILD_TIME = process.env.NEXT_PUBLIC_BUILD_TIME ?? "";
const COMMIT_SHA = process.env.NEXT_PUBLIC_COMMIT_SHA ?? "";
const APP_VERSION = process.env.NEXT_PUBLIC_APP_VERSION ?? "";

function formatJst(iso: string): string | null {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return null;
  // Fixed to JST so the displayed time is unambiguous regardless of the build
  // machine's timezone.
  return new Intl.DateTimeFormat("ja-JP", {
    timeZone: "Asia/Tokyo",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
  }).format(date);
}

export function DocsFooter() {
  const formatted = BUILD_TIME ? formatJst(BUILD_TIME) : null;

  return (
    <footer className="border-t border-line-subtle px-6 py-4 text-center text-xs text-ink-faint">
      {formatted ? (
        <p>
          {APP_VERSION && (
            <>
              <Link href="/docs/changelog" className="hover:text-ink-detail hover:underline">
                v{APP_VERSION}
              </Link>
              {" · "}
            </>
          )}
          最終デプロイ:{" "}
          <time dateTime={BUILD_TIME} className="tabular-nums">
            {formatted}
          </time>{" "}
          (JST)
          {COMMIT_SHA && (
            <>
              {" · "}
              <span className="font-mono">{COMMIT_SHA.slice(0, 7)}</span>
            </>
          )}
        </p>
      ) : (
        <p>{BRAND.name}</p>
      )}
      <p className="mt-1">
        <a
          href="https://pamoi.vercel.app/"
          target="_blank"
          rel="noopener noreferrer"
          className="hover:text-ink-detail hover:underline"
        >
          ホームページ
        </a>
      </p>
    </footer>
  );
}
