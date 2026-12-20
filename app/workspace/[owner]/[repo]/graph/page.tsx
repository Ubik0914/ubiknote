import { auth } from "@/auth";
import { WorkspaceRelogin } from "@/components/workspace-relogin";
import { getGithubAccessToken } from "@/lib/auth/token";

/**
 * The graph view. Like the workspace root, a blank child: WorkspaceShell
 * draws the graph (components/graph/graph-screen.tsx) when the pathname is
 * this one, from the notes it already reads.
 */
export default async function WorkspaceGraphPage() {
  const session = await auth();
  if (!session) return <WorkspaceRelogin />;
  const token = await getGithubAccessToken();
  if (!token) return <WorkspaceRelogin />;
  return <div className="flex flex-1" />;
}
