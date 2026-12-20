// schema.org structured data, as plain objects. Rendered by <JsonLd> into a
// `application/ld+json` script tag.
//
// Kept as builders rather than inline literals so each shape is described
// once, and so the tests can assert the parts search engines actually reject
// a graph over — a missing `@context`, a relative URL, a breadcrumb whose
// positions don't start at 1.

import {
  SITE_DESCRIPTION,
  SITE_NAME,
  absoluteUrl,
  siteUrl,
} from "@/lib/seo/site";

export type JsonLdNode = Record<string, unknown>;

/**
 * The site itself. `WebSite` is what a search engine reads to associate a
 * name with the domain; `SoftwareApplication` says what the thing *is*, which
 * is the difference between being described as a page and being described as
 * a tool.
 *
 * No `potentialAction`/SearchAction: the app's search is inside a signed-in
 * workspace over the user's own notes, so there is no public search URL to
 * point at and claiming one would be a lie a crawler could check.
 */
export function websiteJsonLd(): JsonLdNode {
  return {
    "@context": "https://schema.org",
    "@type": "WebSite",
    "@id": `${siteUrl()}#website`,
    name: SITE_NAME,
    url: siteUrl(),
    description: SITE_DESCRIPTION,
  };
}

export function softwareApplicationJsonLd(): JsonLdNode {
  return {
    "@context": "https://schema.org",
    "@type": "SoftwareApplication",
    "@id": `${siteUrl()}#app`,
    name: SITE_NAME,
    url: siteUrl(),
    description: SITE_DESCRIPTION,
    applicationCategory: "ProductivityApplication",
    operatingSystem: "Web",
    // The app is free to use; the GitHub account it works against is the
    // user's own. Stating the price explicitly is what makes the free-ness
    // machine-readable rather than merely true.
    offers: {
      "@type": "Offer",
      price: "0",
      priceCurrency: "USD",
    },
  };
}

/**
 * A documentation page. `TechArticle` rather than `Article` — these are
 * reference pages about software, and the distinction is the one schema.org
 * draws itself.
 */
export function docArticleJsonLd(doc: {
  slug: string;
  title: string;
  description: string;
}): JsonLdNode {
  const url = absoluteUrl(`/docs/${doc.slug}`);
  return {
    "@context": "https://schema.org",
    "@type": "TechArticle",
    "@id": `${url}#article`,
    headline: doc.title,
    ...(doc.description ? { description: doc.description } : {}),
    url,
    mainEntityOfPage: { "@type": "WebPage", "@id": url },
    isPartOf: { "@id": `${siteUrl()}#website` },
    about: { "@id": `${siteUrl()}#app` },
  };
}

/**
 * The trail to a page, as the crumbs a result listing shows under its title.
 * `items` is ordered root-first and *excludes* the site root, which is added
 * here so every breadcrumb on the site starts the same way.
 */
export function breadcrumbJsonLd(
  items: Array<{ name: string; path: string }>,
): JsonLdNode {
  const trail = [{ name: SITE_NAME, path: "/" }, ...items];
  return {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: trail.map((item, i) => ({
      "@type": "ListItem",
      position: i + 1,
      name: item.name,
      item: absoluteUrl(item.path),
    })),
  };
}
