import { redirect } from "next/navigation";

import { workspaceRootHref } from "@/lib/workspace/workspace-ref";

/**
 * The old address of the notes list. The list is the workspace's front page
 * now — shown only where the address names no page — so this sends a saved
 * link or bookmark there rather than keeping a second copy of it.
 */
export default async function WorkspaceNotesPage({
  params,
}: PageProps<"/workspace/[owner]/[repo]/notes">) {
  const { owner, repo } = await params;
  redirect(workspaceRootHref(owner, repo));
}
