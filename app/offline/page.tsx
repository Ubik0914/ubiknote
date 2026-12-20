import type { Metadata } from "next";

import { noIndex } from "@/lib/seo/site";
import Link from "next/link";

import { OfflineForward } from "@/components/offline-forward";

export const metadata: Metadata = {
  title: "Offline",
  // Shown only when a navigation failed. Indexing it would put "Offline" in
  // results for the product's own name.
  robots: noIndex,
};

// Shown by the service worker when a navigation fails offline (see public/sw.js).
// Kept static and dependency-free so it can be precached and rendered without
// the network. Tone matches the "You are offline" banner in workspace-shell.tsx.
export default function OfflinePage() {
  return (
    <div className="flex min-h-dvh flex-1 flex-col items-center justify-center bg-zinc-50 px-6 dark:bg-black">
      <div className="flex w-full max-w-sm flex-col items-center gap-4 rounded-lg border border-line-subtle bg-surface-deep p-8 text-center shadow-sm">
        <p className="font-mono text-sm text-ink-hint">
          Offline
        </p>
        <h1 className="text-xl font-semibold text-ink-strong">
          You are offline
        </h1>
        <p className="text-sm text-ink-secondary">
          This page isn&apos;t available offline. The local workspace works
          without a network; anything else loads again once you reconnect.
        </p>
        <OfflineForward />
        <Link
          href="/"
          className="w-full rounded-md bg-inverse px-4 py-2 text-sm font-medium text-on-inverse hover:bg-inverse-hover"
        >
          Try again
        </Link>
      </div>
    </div>
  );
}
