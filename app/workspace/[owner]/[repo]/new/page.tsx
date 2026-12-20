import { auth } from "@/auth";
import { NoteView } from "@/components/note-view";
import { WorkspaceRelogin } from "@/components/workspace-relogin";
import { getGithubAccessToken } from "@/lib/auth/token";
import { GithubError } from "@/lib/github/client";
import { getFileContent } from "@/lib/github/file";
import { getTree } from "@/lib/github/tree";
import { checkRepoAccess } from "@/lib/security/repo-access";
import { safeRepoPath } from "@/lib/workspace/path";
import { isTemplatePath } from "@/lib/workspace/templates";
import { typeFromQuery, typeSeed } from "@/lib/workspace/note-types";
import { timestampName } from "@/lib/workspace/untitled-name";

export default async function NewNotePage({
  params,
  searchParams,
}: PageProps<"/workspace/[owner]/[repo]/new">) {
  const session = await auth();
  if (!session) return <WorkspaceRelogin />;

  const token = await getGithubAccessToken();
  if (!token) return <WorkspaceRelogin />;

  const { owner, repo } = await params;
  const sp = await searchParams;
  // ⌘N quick-capture: drop the note straight into /Inbox with a timestamped
  // filename so there's no name prompt — the editor just opens and autosaves.
  const inbox = sp.inbox === "1";
  const folderParam =
    typeof sp.folder === "string" ? sp.folder : undefined;
  const folder = folderParam ? safeRepoPath(folderParam) ?? "" : "";

  // Starting from a template: its text seeds the draft. The path is checked
  // against the template folder rather than trusted, so this parameter can only
  // ever read a Markdown file from `.template/` — not any file in the
  // repository someone puts in a link.
  const templateParam =
    typeof sp.template === "string" ? safeRepoPath(sp.template) : null;
  const templatePath = templateParam && isTemplatePath(templateParam) ? templateParam : null;
  // A kind of note (#892): with no template for it, the draft starts with
  // just its `type` in the frontmatter.
  const typeParam = typeFromQuery(sp.type);

  // An exact draft path, rather than just the folder to drop it in. Today's
  // note is the caller that needs it: its name is the date, decided by the
  // browser's clock, and a folder plus a placeholder cannot say that. Checked
  // like everything else that arrives in a link — inside the workspace, and a
  // Markdown file.
  const pathParam = typeof sp.path === "string" ? safeRepoPath(sp.path) : null;
  const exactPath =
    pathParam && pathParam.toLowerCase().endsWith(".md") ? pathParam : null;

  let allPaths: string[] = [];
  let body = typeParam ? typeSeed(typeParam) : "";
  let ref = "main";
  // Error states are rendered outside the try/catch (react-hooks/error-boundaries).
  let loadError: string | null = null;
  try {
    const access = await checkRepoAccess(token, owner, repo);
    if (!access.ok) {
      loadError = "This workspace is not connected to the app.";
    } else {
      ref = access.meta.default_branch;
      const tree = await getTree(token, owner, repo, ref);
      allPaths = tree.tree.filter((e) => e.type === "blob").map((e) => e.path);
      if (templatePath) {
        // A template that has been deleted or renamed since the menu was drawn
        // opens a blank note rather than an error: the draft is the point, the
        // template was only a head start.
        try {
          body = await getFileContent(token, owner, repo, templatePath, ref);
        } catch {
          body = typeParam ? typeSeed(typeParam) : "";
        }
      }
    }
  } catch (e) {
    console.error("[new-note] fetch failed", { owner, repo }, e);
    const status = e instanceof GithubError ? e.status : 500;
    loadError = status === 404 ? "Workspace not found." : "Failed to load this workspace.";
  }

  if (loadError) {
    return (
      <div className="flex flex-1 items-center justify-center p-8">
        <p className="text-sm text-ink-dim">{loadError}</p>
      </div>
    );
  }

  // Inbox quick-note: a real, timestamped target path, so the draft can be
  // saved without a name prompt — the timestamp is the fallback name when the
  // body has no first line to take one from. Otherwise the path encodes only
  // the target folder and the filename is a placeholder. Either way nothing is
  // written until the user saves; NoteView in draft mode skips the delete step
  // on save.
  const draftPath = exactPath
    ? exactPath
    : inbox
      ? `${folder || "Inbox"}/${timestampName()}.md`
      : folder
        ? `${folder}/.md`
        : ".md";

  return (
    <main className="flex min-h-0 flex-1 flex-col overflow-hidden">
      <NoteView
        owner={owner}
        repo={repo}
        path={draftPath}
        fixedName={Boolean(exactPath)}
        branch={ref}
        rawBody={body}
        renderedBody=""
        allPaths={allPaths}
        frontmatter={{}}
        isDraft
        inbox={inbox}
      />
    </main>
  );
}

