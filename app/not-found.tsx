import { redirect } from "next/navigation";

/**
 * The 404 — a dead end, so it does not stay one: anything that does not
 * resolve goes to the welcome page (`/docs`, the first documentation page and
 * the app's landing) instead of rendering a page about not having found
 * anything.
 *
 * This file used to render that page: an apology plus every documentation page
 * by name, on the reasoning that most 404s here are a docs URL that moved. The
 * trade-off of redirecting instead is worth stating, because it is the usual
 * argument against doing this: a crawler that follows a stale link now gets a
 * redirect to the landing page rather than a 404, which search engines treat
 * as a "soft 404" and may count against the destination. The docs pages carry
 * canonical URLs and are all in the sitemap, so what is lost is the signal that
 * a particular old URL is gone — not the indexing of the pages that exist.
 */
export default function NotFound() {
  redirect("/docs");
}
