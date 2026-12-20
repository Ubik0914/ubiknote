import { auth } from "@/auth";
import { WorkspaceRelogin } from "@/components/workspace-relogin";
import { getGithubAccessToken } from "@/lib/auth/token";

/**
 * Kinds of note (#892). Like the graph, a blank child: WorkspaceShell draws
 * the screen (components/types-screen.tsx) when the pathname is this one,
 * from the notes it already reads.
 */
export default async function WorkspaceTypesPage() {
  const session = await auth();
  if (!session) return <WorkspaceRelogin />;
  const token = await getGithubAccessToken();
  if (!token) return <WorkspaceRelogin />;
  return <div className="flex flex-1" />;
}
