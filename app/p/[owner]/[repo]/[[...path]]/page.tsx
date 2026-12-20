import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";

import { PublishedMarkdown } from "@/components/published-markdown";
import { BRAND } from "@/lib/branding";
import {
  pageDescription,
  pageTitle,
  pathFromSegments,
  publicHref,
  publicIndexHref,
  publicMarkdown,
} from "@/lib/publish/publish";
import { listAssets, listPages, readConfig, readPage } from "@/lib/publish/publish-store";

// A published note (#867), or the list of a workspace's published notes.
// Read from the publish store only — copies made when the note was published
// or saved — so it needs no sign-in, and a note that is not published is not
// here to find. Rendered on every request: turning publishing off must take
// the page down at once, not when a cache runs out.

export const dynamic = "force-dynamic";

type Params = Promise<{ owner: string; repo: string; path?: string[] }>;

async function load(params: Params) {
  const { owner: rawOwner, repo: rawRepo, path } = await params;
  const owner = decodeURIComponent(rawOwner);
  const repo = decodeURIComponent(rawRepo);
  const [config, pages] = await Promise.all([readConfig(owner, repo), listPages(owner, repo)]);
  if (!path || path.length === 0) {
    if (pages.length === 0) return null;
    return { owner, repo, config, pages, page: null, notePath: null };
  }
  let notePath: string;
  try {
    notePath = pathFromSegments(path);
  } catch {
    return null;
  }
  const page = await readPage(owner, repo, notePath);
  if (!page) return null;
  return { owner, repo, config, pages, page, notePath };
}

export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
  const data = await load(params);
  if (!data) return { robots: { index: false, follow: false } };
  const robots = data.config.indexable ? { index: true, follow: true } : { index: false, follow: false };
  if (!data.page || !data.notePath) {
    return { title: { absolute: data.repo }, robots };
  }
  const title = pageTitle(data.notePath);
  const description = pageDescription(data.page.content) || undefined;
  return {
    title: { absolute: `${title} · ${data.repo}` },
    description,
    robots,
    alternates: { canonical: publicHref(data.owner, data.repo, data.notePath) },
    openGraph: { type: "article", title, description },
  };
}

function Shell({ owner, repo, children }: { owner: string; repo: string; children: React.ReactNode }) {
  return (
    <div className="wsd-docs-ground flex min-h-screen flex-col bg-surface-deep text-ink">
      <header className="border-b border-line-subtle px-6 py-3 text-sm">
        <Link href={publicIndexHref(owner, repo)} className="font-semibold text-ink hover:underline">
          {repo}
        </Link>
      </header>
      <main className="mx-auto w-full max-w-3xl flex-1 px-6 py-10">{children}</main>
      <footer className="px-6 py-6 text-center text-[12px] text-ink-muted">
        <Link href="/docs" className="hover:underline">
          Published with {BRAND.name}
        </Link>
      </footer>
    </div>
  );
}

export default async function PublishedPage({ params }: { params: Params }) {
  const data = await load(params);
  if (!data) notFound();
  const { owner, repo, pages } = data;

  if (!data.page || !data.notePath) {
    return (
      <Shell owner={owner} repo={repo}>
        <h1 className="mb-6 text-3xl font-semibold tracking-tight text-[var(--wsd-heading)]">{repo}</h1>
        <ul className="space-y-1.5">
          {pages.map((p) => (
            <li key={p}>
              <Link href={publicHref(owner, repo, p)} className="text-[var(--wsd-link)] hover:underline">
                {p.replace(/\.(md|markdown)$/i, "")}
              </Link>
            </li>
          ))}
        </ul>
      </Shell>
    );
  }

  const assets = [...(await listAssets(owner, repo)).keys()];
  const content = publicMarkdown(data.page.content, { owner, repo, path: data.notePath, pages, assets });
  return (
    <Shell owner={owner} repo={repo}>
      <article>
        <h1 className="mb-4 text-3xl font-semibold leading-tight tracking-tight text-[var(--wsd-heading)]">
          {pageTitle(data.notePath)}
        </h1>
        <PublishedMarkdown content={content} />
        <p className="mt-10 text-[12px] text-ink-muted">
          <time dateTime={new Date(data.page.updatedAt).toISOString()}>
            {new Date(data.page.updatedAt).toISOString().slice(0, 10)}
          </time>
        </p>
      </article>
    </Shell>
  );
}
