import { redirect } from "next/navigation";

import { MISSING_PARAM } from "@/lib/workspace/missing-note";

/**
 * An address inside the local workspace that is not one of its pages: back to
 * its home, which says what was not found. See the GitHub workspace's
 * counterpart, app/workspace/[owner]/[repo]/[...rest]/page.tsx.
 */
export default async function LocalUnknownPage({ params }: { params: Promise<{ rest: string[] }> }) {
  const { rest } = await params;
  const path = rest.map((s) => decodeURIComponent(s)).join("/");
  redirect(`/local?${MISSING_PARAM}=${encodeURIComponent(path)}`);
}
