import type { Metadata } from "next";

import { ImportRedirect } from "@/components/import-redirect";
import { noIndex } from "@/lib/seo/site";

export const metadata: Metadata = {
  title: "URLから取り込み",
  robots: noIndex,
};

/**
 * `/import?url=<page>`: import a page into whichever workspace this browser
 * last had open, without naming it.
 *
 * The workspace-specific address (`/workspace/note/<owner>/<repo>/<folder>/
 * url=<page>`, lib/workspace/import-address.ts) needs the caller to know the
 * repository and folder. Other apps don't — the launcher's feed reader, a
 * shared bookmarklet — so they send people here, and the browser, which does
 * know, forwards them on. The server only checks that `url` is a web address.
 */
export default async function ImportPage({ searchParams }: PageProps<"/import">) {
  const raw = (await searchParams).url;
  const url = typeof raw === "string" ? webAddress(raw) : null;
  return <ImportRedirect url={url} />;
}

function webAddress(raw: string): string | null {
  try {
    const u = new URL(raw.trim());
    return u.protocol === "http:" || u.protocol === "https:" ? u.toString() : null;
  } catch {
    return null;
  }
}
