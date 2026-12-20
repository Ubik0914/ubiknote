import { redirect } from "next/navigation";

import { MISSING_PARAM } from "@/lib/workspace/missing-note";
import { workspaceRootHref } from "@/lib/workspace/workspace-ref";

/**
 * An address inside a workspace that is not one of its pages — a mistyped or
 * outdated link. Back to that workspace's home, which says what was not found
 * (components/home/home-screen.tsx), rather than out of the workspace to the
 * site-wide not-found (app/not-found.tsx). Every real page here is a static
 * segment, which wins over this catch-all.
 */
export default async function WorkspaceUnknownPage({
  params,
}: {
  params: Promise<{ owner: string; repo: string; rest: string[] }>;
}) {
  const { owner, repo, rest } = await params;
  const path = rest.map((s) => decodeURIComponent(s)).join("/");
  redirect(`${workspaceRootHref(decodeURIComponent(owner), decodeURIComponent(repo))}?${MISSING_PARAM}=${encodeURIComponent(path)}`);
}
