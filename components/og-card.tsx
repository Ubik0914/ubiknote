import { SITE_NAME } from "@/lib/seo/site";

// The one layout every OG image on the site uses, so a shared link looks the
// same wherever it came from: eyebrow, title, optional line under it, and the
// wordmark on a rule at the foot.
//
// The palette is the docs site's own — Kanagawa, the theme /docs actually
// wears (lib/docs/appearance.ts) — rather than a look invented for social
// cards. Someone who clicks through should arrive somewhere that matches what
// they clicked.
//
// Written as plain inline styles with explicit `display: flex` on every
// container: satori, which draws these, supports a subset of CSS and treats a
// multi-child element with no display as an error rather than a default.

export const OG_SIZE = { width: 1200, height: 630 } as const;

const INK = "#1f1f28"; // sumiInk — the docs background
const GOLD = "#e6c384"; // carpYellow — headings
const AMBER = "#ff9e3b"; // roninYellow — accent
const PAPER = "#dcd7ba"; // fujiWhite — body text

export function OgCard({
  eyebrow,
  title,
  subtitle,
  /** The line on the rule at the foot. Defaults to the product name — pass
   *  something else where the title already is the product name, so the card
   *  doesn't say "UbikNote" twice. */
  footer = SITE_NAME,
  fontFamily,
}: {
  eyebrow?: string;
  title: string;
  subtitle?: string;
  footer?: string;
  /** Set when a CJK subset loaded; otherwise satori's built-in Latin face. */
  fontFamily?: string;
}) {
  return (
    <div
      style={{
        width: "100%",
        height: "100%",
        display: "flex",
        flexDirection: "column",
        justifyContent: "space-between",
        background: INK,
        padding: 72,
        ...(fontFamily ? { fontFamily } : {}),
      }}
    >
      {/* The accent rule reads as the top edge of the page the link opens. */}
      <div style={{ display: "flex", width: 96, height: 6, background: AMBER }} />

      <div style={{ display: "flex", flexDirection: "column" }}>
        {eyebrow && (
          <div
            style={{
              display: "flex",
              fontSize: 26,
              letterSpacing: 4,
              color: AMBER,
              marginBottom: 20,
            }}
          >
            {eyebrow}
          </div>
        )}
        <div
          style={{
            display: "flex",
            fontSize: title.length > 28 ? 62 : 84,
            lineHeight: 1.15,
            color: GOLD,
          }}
        >
          {title}
        </div>
        {subtitle && (
          <div
            style={{
              display: "flex",
              fontSize: 30,
              lineHeight: 1.4,
              color: PAPER,
              opacity: 0.75,
              marginTop: 24,
              maxWidth: 900,
            }}
          >
            {subtitle}
          </div>
        )}
      </div>

      <div
        style={{
          display: "flex",
          alignItems: "center",
          borderTop: `1px solid ${PAPER}33`,
          paddingTop: 24,
          fontSize: 28,
          color: PAPER,
          opacity: 0.7,
        }}
      >
        {footer}
      </div>
    </div>
  );
}
