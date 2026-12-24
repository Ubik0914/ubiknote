import { UrlImportRun } from "@/components/url-import-run";
import { parseImportAddress } from "@/lib/workspace/import-address";
import type { Metadata } from "next";
import matter from "gray-matter";

import { auth } from "@/auth";
import { NoteAside } from "@/components/note-aside";
import { NoteLoadError } from "@/components/note-load-error";
import { NoteMissing } from "@/components/note-missing";
import { workspaceRootHref } from "@/lib/workspace/workspace-ref";
import { NoteView } from "@/components/note-view";
import { WorkspaceRelogin } from "@/components/workspace-relogin";
import { getGithubAccessToken } from "@/lib/auth/token";
import { GithubError } from "@/lib/github/client";
import { getFileWithSha } from "@/lib/github/file";
import { lastCommitForPath } from "@/lib/github/history";
import { withGithubTrace } from "@/lib/github/trace";
import { getTree } from "@/lib/github/tree";
import { resolveRepoAccess } from "@/lib/security/repo-access";
import { NavTransition } from "@/components/nav-transition";
import { buildOutline } from "@/lib/markdown/outline";
import { transformWikiSyntax } from "@/lib/markdown/transform";
import {
  baseName,
  isHtml,
  isMarkdown,
  joinPathSegments,
  safeRepoPath,
} from "@/lib/workspace/path";
import { HtmlFileView } from "@/components/html-file-view";
import { CanvasView } from "@/components/canvas-view";
import { isCanvasPath } from "@/lib/canvas/json-canvas";

// Title the browser tab after the note itself (e.g. "My Note · UbikNote")
// rather than the generic app name, so tabs and history are recognizable.
export async function generateMetadata({
  params,
}: PageProps<"/workspace/[owner]/[repo]/note/[...path]">): Promise<Metadata> {
  const { path: segments } = await params;
  if (parseImportAddress(segments)) return { title: "URL から取り込み" };
  const path = safeRepoPath(joinPathSegments(segments));
  return { title: path ? baseName(path) : "Note" };
}

export default async function NotePage(
  props: PageProps<"/workspace/[owner]/[repo]/note/[...path]">,
) {
  return withGithubTrace("page:note", () => renderNotePage(props));
}

async function renderNotePage({
  params,
  searchParams,
}: PageProps<"/workspace/[owner]/[repo]/note/[...path]">) {
  const session = await auth();
  if (!session) {
    return <WorkspaceRelogin />;
  }

  const token = await getGithubAccessToken();
  if (!token) {
    return <WorkspaceRelogin />;
  }

  const { owner, repo, path: segments } = await params;

  // `<folder>/url=<page>`: clip the page into the folder rather than open a note.
  const clip = parseImportAddress(segments, await searchParams);
  if (clip) return renderUrlImport({ token, owner, repo, ...clip });

  // Decode segments (non-ASCII may arrive encoded) then validate against traversal.
  const path = safeRepoPath(joinPathSegments(segments));

  if (!path || (!isMarkdown(path) && !isHtml(path) && !isCanvasPath(path))) {
    return <CenterMessage>This note path is invalid.</CenterMessage>;
  }

  // An `.html` file is a page, not a note: it is shown rather than edited, in
  // a frame that can do nothing to the app around it. It shares this route so
  // that every file in the tree has an address of the same shape.
  if (isHtml(path)) {
    return renderHtmlPage({ token, owner, repo, path });
  }

  // A `.canvas` (JSON Canvas, #870): cards on a plane rather than a note.
  if (isCanvasPath(path)) {
    return renderCanvasPage({ token, owner, repo, path });
  }

  let content = "";
  let sha = "";
  let commitSha: string | undefined;
  let allPaths: string[] = [];
  let ref = "";
  // Error states are rendered outside the try/catch (react-hooks/error-boundaries).
  let missing = false;
  let loadError: string | null = null;
  try {
    // Read: any access level (read-write or public read-only) may open a note.
    const access = await resolveRepoAccess(token, owner, repo);
    if (!access.ok) {
      loadError = "This workspace is not connected to the app.";
    } else {
      ref = access.meta.default_branch;
      // The commit is read beside the content, not after it: a save anchors to
      // it so the server can tell whether anything has been committed to this
      // note since this render — which the blob SHA alone cannot answer once a
      // background refresh has handed this page a newer one. Best-effort, and
      // in parallel, so a repo whose history we cannot read still opens.
      const [tree, file, lastCommit] = await Promise.all([
        getTree(token, owner, repo, ref),
        getFileWithSha(token, owner, repo, path, ref),
        lastCommitForPath(token, owner, repo, ref, path).catch(() => null),
      ]);
      allPaths = tree.tree.filter((e) => e.type === "blob").map((e) => e.path);
      content = file.content;
      sha = file.sha;
      commitSha = lastCommit ?? undefined;
    }
  } catch (e) {
    console.error("[note] fetch failed", { owner, repo, path }, e);
    const status = e instanceof GithubError ? e.status : 500;
    // Not there: back to the home, which says so (components/note-missing.tsx).
    if (status === 404) missing = true;
    loadError =
      status === 404
        ? "Note not found."
        : status === 403
          ? "You don't have permission to read this note."
          : "Failed to load this note.";
  }

  if (missing) return <NoteMissing homeHref={workspaceRootHref(owner, repo)} path={path} />;
  if (loadError) {
    return <NoteLoadError message={loadError} owner={owner} repo={repo} />;
  }

  // Parse frontmatter, render wiki syntax, and build an outline. Each step
  // is isolated: malformed YAML or pathological markdown in one note must not
  // turn into a 500 for the whole page.
  let frontmatter: Record<string, unknown> = {};
  let body = content;
  try {
    const parsed = matter(content);
    frontmatter = sanitizeFrontmatter(parsed.data);
    body = parsed.content;
  } catch (e) {
    console.error("[note] frontmatter parse failed", { owner, repo, path }, e);
  }

  let outline: ReturnType<typeof buildOutline> = [];
  try {
    outline = buildOutline(body);
  } catch (e) {
    console.error("[note] outline build failed", { owner, repo, path }, e);
  }

  let rendered = body;
  try {
    rendered = transformWikiSyntax(body, { owner, repo, ref, allPaths });
  } catch (e) {
    console.error("[note] transform failed", { owner, repo, path }, e);
  }

  const wordCount = body.trim() ? body.trim().split(/\s+/).length : 0;
  const charCount = body.length;

  return (
    <NavTransition>
      <main className="flex min-h-0 flex-1 flex-col overflow-hidden">
        <NoteView
          owner={owner}
          repo={repo}
          path={path}
          branch={ref}
          sha={sha}
          commitSha={commitSha}
          // The editor edits — and saves — the *whole* file, frontmatter
          // included, so an in-place save (incl. autosave) round-trips the
          // YAML instead of silently dropping it. Outline/stats below still
          // derive from the frontmatter-stripped body.
          rawBody={content}
          renderedBody={rendered}
          allPaths={allPaths}
          frontmatter={frontmatter}
        />
      </main>
      <NoteAside
        owner={owner}
        repo={repo}
        gitRef={ref}
        outline={outline}
        stats={{ words: wordCount, chars: charCount }}
        path={path}
      />
    </NavTransition>
  );
}

async function renderCanvasPage({
  token,
  owner,
  repo,
  path,
}: {
  token: string;
  owner: string;
  repo: string;
  path: string;
}) {
  let loaded: { content: string; sha: string; allPaths: string[]; ref: string; readOnly: boolean } | null = null;
  let loadError: string | null = null;
  try {
    const access = await resolveRepoAccess(token, owner, repo);
    if (!access.ok) {
      loadError = "This workspace is not connected to the app.";
    } else {
      const ref = access.meta.default_branch;
      const [tree, file] = await Promise.all([
        getTree(token, owner, repo, ref),
        getFileWithSha(token, owner, repo, path, ref),
      ]);
      loaded = {
        content: file.content,
        sha: file.sha,
        ref,
        allPaths: tree.tree.filter((e) => e.type === "blob").map((e) => e.path),
        readOnly: access.mode !== "readwrite",
      };
    }
  } catch (e) {
    console.error("[canvas] fetch failed", { owner, repo, path }, e);
    const status = e instanceof GithubError ? e.status : 500;
    if (status === 404) return <NoteMissing homeHref={workspaceRootHref(owner, repo)} path={path} />;
    loadError = "Failed to load this file.";
  }
  if (loadError || !loaded) {
    return <NoteLoadError message={loadError ?? "Failed to load this file."} owner={owner} repo={repo} />;
  }
  return (
    <NavTransition>
      <main className="flex min-h-0 flex-1 flex-col overflow-hidden">
        <CanvasView
          key={`${path}@${loaded.sha}`}
          owner={owner}
          repo={repo}
          branch={loaded.ref}
          path={path}
          initialText={loaded.content}
          initialSha={loaded.sha}
          allPaths={loaded.allPaths}
          readOnly={loaded.readOnly}
        />
      </main>
    </NavTransition>
  );
}

async function renderHtmlPage({
  token,
  owner,
  repo,
  path,
}: {
  token: string;
  owner: string;
  repo: string;
  path: string;
}) {
  try {
    const access = await resolveRepoAccess(token, owner, repo);
    if (!access.ok) {
      return <NoteLoadError message="This workspace is not connected to the app." owner={owner} repo={repo} />;
    }
    const file = await getFileWithSha(token, owner, repo, path, access.meta.default_branch);
    return (
      <NavTransition>
        <main className="flex min-h-0 flex-1 flex-col overflow-hidden">
          <HtmlFileView owner={owner} repo={repo} path={path} html={file.content} />
        </main>
      </NavTransition>
    );
  } catch (e) {
    console.error("[html] fetch failed", { owner, repo, path }, e);
    const status = e instanceof GithubError ? e.status : 500;
    if (status === 404) return <NoteMissing homeHref={workspaceRootHref(owner, repo)} path={path} />;
    return (
      <NoteLoadError
        message={status === 404 ? "File not found." : "Failed to load this file."}
        owner={owner}
        repo={repo}
      />
    );
  }
}

async function renderUrlImport({
  token,
  owner,
  repo,
  dir,
  url,
}: {
  token: string;
  owner: string;
  repo: string;
  dir: string;
  url: string;
}) {
  let loadError: string | null = null;
  let branch = "";
  let existingPaths: string[] = [];
  let readOnly = false;
  try {
    const access = await resolveRepoAccess(token, owner, repo);
    if (!access.ok) {
      loadError = "This workspace is not connected to the app.";
    } else {
      branch = access.meta.default_branch;
      readOnly = access.mode !== "readwrite";
      const tree = await getTree(token, owner, repo, branch);
      existingPaths = tree.tree.filter((e) => e.type === "blob").map((e) => e.path);
    }
  } catch (e) {
    console.error("[note] url import setup failed", { owner, repo }, e);
    loadError = "Failed to load this workspace.";
  }
  if (loadError) {
    return <NoteLoadError message={loadError} owner={owner} repo={repo} />;
  }
  return (
    <UrlImportRun
      owner={owner}
      repo={repo}
      branch={branch}
      dir={dir}
      url={url}
      existingPaths={existingPaths}
      readOnly={readOnly}
    />
  );
}

function CenterMessage({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex flex-1 items-center justify-center p-8">
      <p className="text-sm text-ink-dim">{children}</p>
    </div>
  );
}

// js-yaml (via gray-matter) can return Date, undefined, or other types that
// aren't always safe to hand to a Client Component. A JSON round-trip coerces
// Date to an ISO string and drops anything non-serializable.
function sanitizeFrontmatter(data: unknown): Record<string, unknown> {
  if (!data || typeof data !== "object") return {};
  try {
    return JSON.parse(JSON.stringify(data)) as Record<string, unknown>;
  } catch {
    return {};
  }
}
