import type { Metadata } from "next";

import { OfflineWorkspace } from "@/components/offline-workspace";
import { noIndex } from "@/lib/seo/site";
import { loadAppConfig } from "@/lib/axisnote/config";

export const metadata: Metadata = { title: "Offline", robots: noIndex };

// The page the service worker keeps for GitHub workspaces and serves at any
// /workspace address while there is no network (public/sw.js). It carries no
// one's notes and needs no session: the notes are read in the browser, from
// what this device already holds (components/offline-workspace.tsx). Only the
// app's own defaults — its theme list and settings — come from here.
export default async function OfflineWorkspacePage() {
  const config = await loadAppConfig();
  return (
    <OfflineWorkspace
      themes={config.themes.map((t) => ({ value: t.slug, label: t.label }))}
      defaultThemeSlug={config.defaultThemeSlug}
      appDefaults={{
        settings: config.settings,
        appearance: config.appearance,
        keybindings: config.keybindings,
      }}
    />
  );
}
