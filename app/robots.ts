import type { MetadataRoute } from "next";

import { DISALLOWED_PREFIXES, absoluteUrl, siteUrl } from "@/lib/seo/site";

// /robots.txt — see lib/seo/site.ts for why each prefix is disallowed, and
// why the pages carry `robots: { index: false }` as well rather than instead.

export default function robots(): MetadataRoute.Robots {
  return {
    rules: {
      userAgent: "*",
      allow: "/",
      disallow: [...DISALLOWED_PREFIXES],
    },
    sitemap: absoluteUrl("/sitemap.xml"),
    host: siteUrl(),
  };
}
