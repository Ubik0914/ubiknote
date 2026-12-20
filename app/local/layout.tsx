import type { Metadata } from "next";

import { LocalWorkspaceShell } from "@/components/local/local-workspace-shell";
import { loadAppConfig } from "@/lib/axisnote/config";
import { noIndex } from "@/lib/seo/site";

// Same reasoning as the GitHub workspace layout: every route below this one
// addresses a note in someone's own store. Marked once, here, so a new page
// under /local can't be added without it.
export const metadata: Metadata = { robots: noIndex };

// The local workspace reuses the same shell as the GitHub workspace. The tree
// still comes from the browser — LocalWorkspaceShell builds it from IndexedDB
// or a linked folder, so there is no auth and no repository read here.
//
// The theme catalog does come from the server, as it does for /workspace. It
// describes the app's own `.axisnote/themes`, not the workspace's, and those
// stylesheets are `@import`ed into globals.css — so every theme is already in
// the bundle on this route. Only the list of their names was missing, which is
// why the local workspace offered a theme picker with nothing in it.
//
// So do the rest of `.axisnote`'s defaults — settings, light/dark, shortcuts.
// Only the theme was passed for a long time, so the local workspace ran on the
// code's built-in values instead. The workspace's own files, in its store, are
// laid over these in the browser (lib/workspace/local-config.ts).
export default async function LocalLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const config = await loadAppConfig();
  return (
    <LocalWorkspaceShell
      themes={config.themes.map((t) => ({ value: t.slug, label: t.label }))}
      appDefaults={{
        settings: config.settings,
        appearance: config.appearance,
        keybindings: config.keybindings,
      }}
    >
      {children}
    </LocalWorkspaceShell>
  );
}
