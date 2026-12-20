// Pulling the few facts a bookmark card shows out of a fetched page.
//
// Deliberately a small regex pass rather than a DOM parse: only `<head>` is
// interesting, the input is untrusted, and nothing here is ever interpreted as
// markup — every field comes back as plain text for React to render as text.

export type LinkMetadata = {
  title: string | null;
  description: string | null;
  /** Absolute http(s) image URL, or null. */
  image: string | null;
  siteName: string | null;
};

const ENTITIES: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  "#39": "'",
  apos: "'",
  nbsp: " ",
};

function decodeEntities(text: string): string {
  return text.replace(/&(#\d+|#x[0-9a-f]+|\w+);/gi, (whole, name: string) => {
    const key = name.toLowerCase();
    if (ENTITIES[key]) return ENTITIES[key];
    if (key.startsWith("#x")) {
      const code = parseInt(key.slice(2), 16);
      return Number.isFinite(code) ? String.fromCodePoint(code) : whole;
    }
    if (key.startsWith("#")) {
      const code = Number(key.slice(1));
      return Number.isFinite(code) ? String.fromCodePoint(code) : whole;
    }
    return whole;
  });
}

function clean(value: string | null, max = 300): string | null {
  if (value === null) return null;
  const text = decodeEntities(value).replace(/\s+/g, " ").trim();
  if (!text) return null;
  return text.length > max ? `${text.slice(0, max)}…` : text;
}

/**
 * Value of the first `<meta>` whose `property`/`name` matches, in the order the
 * names are given. Attribute order varies by site, so both orders are tried.
 */
function metaContent(html: string, names: string[]): string | null {
  for (const name of names) {
    const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const patterns = [
      new RegExp(
        `<meta[^>]+(?:property|name)\\s*=\\s*["']${escaped}["'][^>]*\\scontent\\s*=\\s*["']([^"']*)["']`,
        "i",
      ),
      new RegExp(
        `<meta[^>]+content\\s*=\\s*["']([^"']*)["'][^>]*\\s(?:property|name)\\s*=\\s*["']${escaped}["']`,
        "i",
      ),
    ];
    for (const pattern of patterns) {
      const match = pattern.exec(html);
      if (match) return match[1];
    }
  }
  return null;
}

/**
 * Reads title / description / image / site name out of a page, preferring
 * Open Graph and falling back to the plain `<title>`. `pageUrl` resolves a
 * relative `og:image`; a resolved image that isn't http(s) is dropped rather
 * than handed to an `<img>`.
 */
export function parseLinkMetadata(html: string, pageUrl: string): LinkMetadata {
  const head = html.slice(0, 200_000);

  const title =
    clean(metaContent(head, ["og:title", "twitter:title"])) ??
    clean(/<title[^>]*>([\s\S]*?)<\/title>/i.exec(head)?.[1] ?? null);

  const description = clean(
    metaContent(head, ["og:description", "twitter:description", "description"]),
  );

  const siteName = clean(metaContent(head, ["og:site_name"]), 80);

  let image: string | null = null;
  const rawImage = metaContent(head, ["og:image", "twitter:image", "og:image:url"]);
  if (rawImage) {
    try {
      const resolved = new URL(decodeEntities(rawImage).trim(), pageUrl);
      if (resolved.protocol === "http:" || resolved.protocol === "https:") {
        image = resolved.toString();
      }
    } catch {
      image = null;
    }
  }

  return { title, description, image, siteName };
}
