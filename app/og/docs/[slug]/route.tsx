import { ImageResponse } from "next/og";

import { OG_SIZE, OgCard } from "@/components/og-card";
import { loadDoc, loadDocs } from "@/lib/docs/loader";
import { loadOgFont } from "@/lib/seo/og-font";

// A social card per documentation page, carrying that page's own title —
// which is the whole point of sharing a doc link rather than the site's.
//
// A route handler rather than an `opengraph-image.tsx` beside the page,
// because the docs live under an *optional* catch-all (`/docs/[[...slug]]`)
// and Next refuses any segment after one — which is what a metadata file
// convention becomes. The doc page names this URL in its own metadata
// instead, so the wiring is explicit rather than by convention.
//
// Keyed by slug, not by free text in a query string: an image route that
// draws whatever it is given is a way to host arbitrary images, with our
// domain's name on them. Only a real doc renders here.

export const dynamicParams = false;

export async function generateStaticParams() {
  const docs = await loadDocs();
  return docs.map((doc) => ({ slug: doc.slug }));
}

const EYEBROW = "DOCS";

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ slug: string }> },
) {
  const doc = await loadDoc((await params).slug);
  if (!doc) return new Response("Not found", { status: 404 });

  const font = await loadOgFont(`${EYEBROW}${doc.title}${doc.description}`);
  return new ImageResponse(
    (
      <OgCard
        eyebrow={EYEBROW}
        title={doc.title}
        subtitle={doc.description || undefined}
        fontFamily={font ? font.name : undefined}
      />
    ),
    { ...OG_SIZE, fonts: font ? [font] : undefined },
  );
}
