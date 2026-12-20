import type { Metadata } from "next";

import { DocsNavProvider } from "@/components/docs/docs-nav-context";
import { DocsFooter } from "@/components/docs/docs-footer";
import { DocsSidebar } from "@/components/docs/docs-sidebar";
import { DocsTopbar } from "@/components/docs/docs-topbar";
import { groupDocs, loadDocs } from "@/lib/docs/loader";
import { BRAND } from "@/lib/branding";

export const metadata: Metadata = {
  title: {
    default: BRAND.docsName,
    template: `%s · ${BRAND.docsName}`,
  },
  description: `${BRAND.name} のドキュメント。`,
};

// The documentation site shell: a fixed top bar, a left navigation rail built
// from docs/*.md, and the page content. Static — no auth — so it also serves
// as the public landing.
export default async function DocsLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const groups = groupDocs(await loadDocs()).map((g) => ({
    name: g.name,
    pages: g.pages.map((p) => ({
      slug: p.slug,
      title: p.title,
      // The page's `##` headings, opened under it in the rail.
      sections: p.toc.filter((e) => e.depth === 2).map((e) => ({ slug: e.slug, text: e.text })),
    })),
  }));
  const pages = groups.flatMap((g) => g.pages.map(({ slug, title }) => ({ slug, title })));

  return (
    <DocsNavProvider>
      {/* Surfaces go through the zinc/white palette rather than literal hex, so
          the docs theme (lib/docs/appearance.ts) can recolour them — a theme
          works by redefining `--color-*`, which an arbitrary value bypasses.
          zinc-950 is the default palette's near-black, so the untinted look is
          unchanged. */}
      <div className="wsd-docs-ground flex min-h-screen flex-col bg-surface-deep text-ink">
        <DocsTopbar pages={pages} />
        <div className="mx-auto flex w-full max-w-[100rem] flex-1">
          <DocsSidebar groups={groups} />
          <main className="min-w-0 flex-1">{children}</main>
        </div>
        <DocsFooter />
      </div>
    </DocsNavProvider>
  );
}
