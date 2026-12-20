import { auth } from "@/auth";
import { WorkspaceRelogin } from "@/components/workspace-relogin";
import { getGithubAccessToken } from "@/lib/auth/token";

export default async function WorkspaceIndexPage() {
  const session = await auth();
  if (!session) return <WorkspaceRelogin />;

  const token = await getGithubAccessToken();
  if (!token) return <WorkspaceRelogin />;

  // WorkspaceShell swaps this blank child for the notes list (一覧) when the
  // pathname is the repo root, so the workspace home opens on the board.
  return <div className="flex flex-1" />;
}
