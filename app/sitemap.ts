import { stat } from "node:fs/promises";
import path from "node:path";

import type { MetadataRoute } from "next";

import { absoluteUrl } from "@/lib/seo/site";
import { loadDocs } from "@/lib/docs/loader";

// /sitemap.xml — every page a stranger can usefully land on, which here means
// the landing page, the docs and the contact form. The app itself is not in
// it: /workspace and
// /local render someone's own notes behind a sign-in or inside their browser,
// so those URLs are addresses, not pages, and listing them would invite
// crawlers to fetch what they will only be redirected away from.
//
// `lastModified` comes from each Markdown file's mtime rather than from the
// build clock. A sitemap that claims every page changed on every deploy
// teaches a crawler to ignore the field.

async function docLastModified(slug: string): Promise<Date | undefined> {
  try {
    const s = await stat(path.join(process.cwd(), "docs", `${slug}.md`));
    return s.mtime;
  } catch {
    // In a standalone build the source Markdown may not be on disk beside the
    // server. Omitting the date is honest; guessing one is not.
    return undefined;
  }
}

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const docs = await loadDocs();

  const docEntries = await Promise.all(
    docs.map(async (doc) => ({
      url: absoluteUrl(`/docs/${doc.slug}`),
      lastModified: await docLastModified(doc.slug),
      changeFrequency: "monthly" as const,
      priority: 0.7,
    })),
  );

  return [
    {
      // The landing page. "/" only redirects — here, to signing in, or into a
      // workspace — so this is the page a stranger actually arrives on, and
      // it carries the top priority. The docs index held this slot while it
      // was doing the job; it is a reference section again.
      url: absoluteUrl("/welcome"),
      changeFrequency: "monthly",
      priority: 1,
    },
    {
      url: absoluteUrl("/docs"),
      lastModified: docEntries[0]?.lastModified,
      changeFrequency: "weekly",
      priority: 0.8,
    },
    ...docEntries,
    {
      url: absoluteUrl("/contact"),
      changeFrequency: "yearly",
      priority: 0.3,
    },
  ];
}
