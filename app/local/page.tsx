import type { Metadata } from "next";

import { noIndex } from "@/lib/seo/site";

export const metadata: Metadata = {
  title: "Local workspace",
  description:
    "A browser-only Markdown workspace stored in IndexedDB — no sign-in, no server.",
  // Someone's own notes, rendered entirely in their browser. There is nothing
  // here to index, and the URLs under it name their files.
  robots: noIndex,
};

// The local workspace root. Like the GitHub workspace root, this renders a blank child;
// WorkspaceShell swaps it for the file-list empty state when the pathname is the
// workspace root (`/local`).
export default function LocalRootPage() {
  return <div className="flex flex-1" />;
}
