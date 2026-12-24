import { loadDocsSource } from "@/lib/docs/loader";

// docs/*.md as they are written, for docs.ubikgear.com (Ubik0914/ubikgear.docs),
// which draws every UBIK GEAR service's documentation on one site. The files
// stay here; that site reads this address.
//
// Outside /docs so that a redirect of /docs/* to that site never catches it.
export const dynamic = "force-static";

export async function GET() {
  return Response.json(await loadDocsSource());
}
