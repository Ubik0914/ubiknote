import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";

import { MarkdownView } from "@/components/markdown-view";
import { loadDoc, loadDocs } from "@/lib/docs/loader";
import { JsonLd } from "@/components/json-ld";
import {
  breadcrumbJsonLd,
  docArticleJsonLd,
} from "@/lib/seo/structured-data";

// Statically render every docs page plus the index (empty slug).
export async function generateStaticParams() {
  const docs = await loadDocs();
  return [{ slug: [] as string[] }, ...docs.map((d) => ({ slug: [d.slug] }))];
}

// Resolve the requested doc: `/docs` → the first page (lowest order), else the
// slug. Anything else 404s.
async function resolve(slug: string[] | undefined) {
  if (!slug || slug.length === 0) {
    const all = await loadDocs();
    return all[0] ?? null;
  }
  if (slug.length > 1) return null;
  return loadDoc(slug[0]);
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug?: string[] }>;
}): Promise<Metadata> {
  const slug = (await params).slug;
  const doc = await resolve(slug);
  if (!doc) return {};
  const description = doc.description || undefined;
  // `/docs` and `/docs/<first-page-slug>` render the same page, so one of
  // them has to be the address. The bare `/docs` wins — it is what is linked
  // from everywhere else — and the slug URL points at it rather than
  // competing with it for the same content.
  const canonical = slug && slug.length > 0 ? `/docs/${doc.slug}` : "/docs";
  return {
    title: doc.title,
    description,
    alternates: { canonical },
    openGraph: {
      type: "article",
      title: doc.title,
      description,
      url: canonical,
      // Named explicitly rather than picked up by file convention: an
      // `opengraph-image.tsx` cannot sit beside an optional catch-all route.
      // See app/og/docs/[slug]/route.tsx.
      images: [{ url: `/og/docs/${doc.slug}`, width: 1200, height: 630, alt: doc.title }],
    },
    twitter: {
      title: doc.title,
      description,
      images: [`/og/docs/${doc.slug}`],
    },
  };
}

export default async function DocPage({
  params,
}: {
  params: Promise<{ slug?: string[] }>;
}) {
  const doc = await resolve((await params).slug);
  // A docs slug that does not exist is the commonest 404 here — a page that
  // was renamed, or a typed URL. It goes to the welcome page like every other
  // dead end (app/not-found.tsx), and it has to say so itself: `notFound()`
  // from a prerendered segment renders the 404 boundary rather than running
  // it, so the redirect that boundary performs never happens.
  if (!doc) redirect("/docs");

  // The page after this one in the sidebar's order: where a reader who has
  // finished this page goes next.
  const all = await loadDocs();
  const next = all[all.findIndex((d) => d.slug === doc.slug) + 1];

  return (
    <div className="flex justify-center gap-8 px-6 py-10 md:px-10">
      <JsonLd
        data={[
          docArticleJsonLd(doc),
          breadcrumbJsonLd([
            { name: "Docs", path: "/docs" },
            { name: doc.title, path: `/docs/${doc.slug}` },
          ]),
        ]}
      />
      <div key={doc.slug} className="wsd-docs-article min-w-0 max-w-3xl flex-1">
        {/* The title is shown here, inline in the page, rather than only in
            the browser tab (generateMetadata above) — see loader.ts's
            stripLeadingHeading, which drops the body's own duplicate `#
            heading` now that this is the one canonical place it renders. */}
        <h1 className="text-3xl font-semibold leading-tight tracking-tight text-[var(--wsd-heading)]">
          {doc.title}
        </h1>
        {/* The page's purpose in one sentence (frontmatter `description`).
            The body starts after it rather than restating it. */}
        {doc.description && <p className="wsd-docs-lead">{doc.description}</p>}
        <MarkdownView content={doc.body} />
        {next && (
          <nav aria-label="次のページ" className="wsd-docs-next">
            <Link href={`/docs/${next.slug}`}>
              <span className="wsd-docs-next-label">次へ</span>
              <span className="wsd-docs-next-title">{next.title} →</span>
            </Link>
          </nav>
        )}
      </div>
    </div>
  );
}
