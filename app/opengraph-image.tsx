import { ImageResponse } from "next/og";

import { OG_SIZE, OgCard } from "@/components/og-card";
import { SITE_DESCRIPTION, SITE_NAME, siteUrl } from "@/lib/seo/site";
import { loadOgFont } from "@/lib/seo/og-font";

// The site's default social card — what every page without one of its own
// shares as. Next also emits it as `twitter:image`.

export const alt = `${SITE_NAME} — ${SITE_DESCRIPTION}`;
export const size = OG_SIZE;
export const contentType = "image/png";

const EYEBROW = "GITHUB AS A MARKDOWN WORKSPACE";
const SUBTITLE =
  "リポジトリをそのままノートに。読んで、書いて、コミットまでブラウザで。";

export default async function Image() {
  // The title here *is* the product name, so the foot shows the address
  // instead of repeating it.
  const footer = siteUrl().replace(/^https?:\/\//, "");
  const font = await loadOgFont(`${EYEBROW}${SITE_NAME}${SUBTITLE}${footer}`);
  return new ImageResponse(
    (
      <OgCard
        eyebrow={EYEBROW}
        title={SITE_NAME}
        subtitle={SUBTITLE}
        footer={footer}
        fontFamily={font ? font.name : undefined}
      />
    ),
    { ...size, fonts: font ? [font] : undefined },
  );
}
