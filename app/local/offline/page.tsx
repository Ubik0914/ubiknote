import type { Metadata } from "next";
import { Suspense } from "react";

import { LocalOfflineRoute } from "@/components/local/local-offline-route";
import { noIndex } from "@/lib/seo/site";

export const metadata: Metadata = { title: "Local workspace", robots: noIndex };

// The page the service worker keeps for the local workspace and serves at any
// /local address while there is no network (public/sw.js). It draws whatever
// the address names, in the browser — see components/local/local-offline-route.tsx.
// Opened at its own address it is just the workspace root.
export default function LocalOfflinePage() {
  return (
    <Suspense>
      <LocalOfflineRoute />
    </Suspense>
  );
}
