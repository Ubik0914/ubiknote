import { auth } from "@/auth";
import { WorkspaceRelogin } from "@/components/workspace-relogin";
import { getGithubAccessToken } from "@/lib/auth/token";

/**
 * Workspace Protocol. Like the graph, a blank child: WorkspaceShell draws the
 * screen (components/protocols/protocols-screen.tsx) when the pathname is
 * this one.
 */
export default async function WorkspaceProtocolsPage() {
  const session = await auth();
  if (!session) return <WorkspaceRelogin />;
  const token = await getGithubAccessToken();
  if (!token) return <WorkspaceRelogin />;
  return <div className="flex flex-1" />;
}
