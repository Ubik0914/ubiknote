import { auth } from "@/auth";
import { ThemeStudio } from "@/components/theme-studio";
import { WorkspaceRelogin } from "@/components/workspace-relogin";
import { getGithubAccessToken } from "@/lib/auth/token";
import { getTree } from "@/lib/github/tree";
import { resolveRepoAccess } from "@/lib/security/repo-access";
import { customThemesFromPaths } from "@/lib/workspace/custom-theme";

/** The custom-theme page for a GitHub workspace (components/theme-studio.tsx). */
export default async function WorkspaceThemesPage({
  params,
}: PageProps<"/workspace/[owner]/[repo]/themes">) {
  const session = await auth();
  if (!session) return <WorkspaceRelogin />;
  const token = await getGithubAccessToken();
  if (!token) return <WorkspaceRelogin />;

  const { owner, repo } = await params;
  let ref = "main";
  let readOnly = true;
  let themes: ReturnType<typeof customThemesFromPaths> = [];
  try {
    const access = await resolveRepoAccess(token, owner, repo);
    if (access.ok) {
      ref = access.meta.default_branch;
      readOnly = access.mode === "readonly";
      const tree = await getTree(token, owner, repo, ref);
      themes = customThemesFromPaths(tree.tree.map((entry) => entry.path));
    }
  } catch {
    // The page still opens; saving reports what went wrong.
  }

  return <ThemeStudio owner={owner} repo={repo} gitRef={ref} themes={themes} readOnly={readOnly} />;
}
