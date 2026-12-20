import { parseLinkMetadata } from "@/lib/markdown/link-metadata";
import { fetchPublicHtml } from "@/lib/net/fetch-page";
import { withWorkspaceRoute } from "@/lib/security/route";
import { BRAND } from "@/lib/branding";

// Reads the title/description/image of a bookmarked link, for the card that
// ```bookmark blocks render.
//
// The fetch itself goes through the fence in lib/net/fetch-page.ts, which is
// where the SSRF reasoning lives. This route's half of it is the session and
// the rate limit: signed in, with a usable GitHub token, and capped per user,
// so the deployment is not an open proxy. The reply is four plain strings,
// never the fetched bytes.

const RATE_LIMIT = 30;
const RATE_WINDOW_MS = 60_000;

// Signed in, a usable GitHub token and the per-user budget are the wrapper's
// (lib/security/route.ts, #470). No repository is involved.
export const GET = withWorkspaceRoute(
  {
    access: "none",
    rateLimit: { prefix: "link-preview", limit: RATE_LIMIT, windowMs: RATE_WINDOW_MS },
  },
  async ({ searchParams }) => {
    const requested = searchParams.get("url");
    if (!requested) {
      return Response.json({ error: "url is required" }, { status: 400 });
    }

    const page = await fetchPublicHtml(requested, {
      userAgent: `${BRAND.userAgent}-link-preview`,
    });
    if (!page.ok) {
      if (page.reason === "unsupported-url") {
        return Response.json({ error: "Unsupported URL" }, { status: 400 });
      }
      if (page.reason === "not-html") {
        return Response.json({ error: "Not an HTML page" }, { status: 415 });
      }
      return Response.json({ error: "Could not load link" }, { status: 502 });
    }

    const metadata = parseLinkMetadata(page.html, page.url);
    return Response.json(
      { url: page.url, ...metadata },
      // Cheap protection against a note full of cards re-fetching on every
      // render; the reply holds nothing user-specific.
      { headers: { "Cache-Control": "private, max-age=3600" } },
    );
  },
);
