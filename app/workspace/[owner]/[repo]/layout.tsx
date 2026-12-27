import type { Metadata } from "next";
import { headers } from "next/headers";
import { Suspense } from "react";

import { auth } from "@/auth";
import { CachedWorkspaceOverlay } from "@/components/cached-workspace-overlay";
import { EmptyRepo } from "@/components/empty-repo";
import { ExitWorkspaceLink } from "@/components/exit-workspace-link";
import { RateLimitNotice } from "@/components/rate-limit-notice";
import { RepoNotConnected } from "@/components/repo-not-connected";
import { WorkspaceOpeningSkeleton } from "@/components/workspace-opening-skeleton";
import { WorkspaceRelogin } from "@/components/workspace-relogin";
import type { RepoRow } from "@/components/repositories-tree";
import { WorkspaceShell } from "@/components/workspace-shell";
import { getSessionJwt } from "@/lib/auth/token";
import { GithubError } from "@/lib/github/client";
import { githubAppSettingsUrl } from "@/lib/github/hosts";
import { installationSettingsUrl, listRepos } from "@/lib/github/repos";
import { withGithubTrace } from "@/lib/github/trace";
import { getTree } from "@/lib/github/tree";
import {
  getAllowedRepoIds,
  invalidateAllowedRepoIds,
  resolveRepoAccess,
} from "@/lib/security/repo-access";
import { buildFileTree } from "@/lib/workspace/tree";
import { noIndex } from "@/lib/seo/site";
import { acceptLanguageTags, type Locale, resolveLocale } from "@/lib/i18n/locale";

// Everything under /workspace renders a signed-in user's own repository. A
// crawler gets the sign-in page, but the URL it was following already names
// someone's repo and note — so the whole subtree is marked, at the layout,
// rather than page by page where one could be missed. robots.txt disallows
// the prefix too; this covers a crawler that fetched anyway, following a link
// from somewhere we don't control.
export const metadata: Metadata = { robots: noIndex };
import { loadAppConfig } from "@/lib/axisnote/config";
import { ensureWorkspaceConfig } from "@/lib/axisnote/ensure";
import { loadWorkspaceAppSettings } from "@/lib/axisnote/workspace-settings";

/**
 * Opening a workspace is a chain of reads before anything can be drawn: the
 * session, then GitHub for access, the file tree, the workspace's own
 * settings, and the repo list for the switcher. All of it happens here, in
 * the layout, because the shell around every note needs it.
 *
 * `loading.tsx` cannot stand in for that. It sits *below* the layout in the
 * component hierarchy, so it covers this layout's children and not the
 * layout's own data — a layout that awaits uncached data simply blocks, and
 * the browser holds the previous page (a blank one, on a cold URL) until it
 * is done (node_modules/next/dist/docs/01-app/03-api-reference/
 * 03-file-conventions/layout.md, "Interaction with loading.js").
 *
 * The fix that file prescribes: keep the layout itself synchronous and put
 * the awaiting part inside its own Suspense boundary. The skeleton is then
 * static, so it is the first byte out, and the real shell swaps in when
 * GitHub answers.
 */
export default function WorkspaceLayout({
  children,
  params,
}: LayoutProps<"/workspace/[owner]/[repo]">) {
  return (
    <>
      {/* Outside the boundary on purpose. A client component *inside* a
          Suspense fallback never mounts on the client — the fallback is
          server-rendered and swapped out when the boundary resolves — so the
          cached paint cannot live in the placeholder, however natural that
          looks. See components/cached-workspace-overlay.tsx. */}
      <CachedWorkspaceOverlay />
      <Suspense fallback={<WorkspaceOpeningSkeleton />}>
        <WorkspaceFrame params={params}>{children}</WorkspaceFrame>
      </Suspense>
    </>
  );
}

function WorkspaceFrame(props: LayoutProps<"/workspace/[owner]/[repo]">) {
  return withGithubTrace("page:workspace-layout", () => renderWorkspaceFrame(props));
}

async function renderWorkspaceFrame({
  children,
  params,
}: LayoutProps<"/workspace/[owner]/[repo]">) {
  // A lapsed session no longer bounces the user out to the landing page or
  // repository list. We stay on this URL and render an in-place "sign in again"
  // prompt (WorkspaceRelogin), so re-authenticating returns them right here.
  const session = await auth();
  if (!session) {
    return <WorkspaceRelogin />;
  }

  const jwt = await getSessionJwt();
  const token = jwt?.accessToken;
  if (!token) {
    return <WorkspaceRelogin />;
  }

  const { owner, repo } = await params;

  // The app's own theme catalog and deployment-level defaults.
  const config = await loadAppConfig();

  let ref = "";
  let nodes: ReturnType<typeof buildFileTree> = [];
  // The tree's own sha, handed to the shell so it can tell a refresh that
  // brought something new from one that came back with the tree it already
  // had — see `treeSha` in components/workspace-shell.tsx.
  let treeSha: string | null = null;
  let treeIncomplete = false;
  let error: { status: number; message: string; retryAfterSeconds?: number } | null = null;
  // The repo exists but the GitHub App was not granted it: the one 403 whose
  // way out is known, so it gets a screen that leads there.
  let notConnected = false;
  // Read-only when the user reached a public, opted-in workspace without write
  // access (see resolveRepoAccess). Drives the client's read-only UX; the real
  // guard is server-side (write routes still use the strict checkRepoAccess).
  let readOnly = false;
  let repoPrivate = false;
  // Every repo the user can open, for the sidebar's top-level directory list
  // (replaces the standalone Repositories page). Handed to the client as a
  // promise rather than a value: nothing in the first paint needs it, and
  // waiting for it here used to add two serial GitHub round trips to every
  // workspace render. Best-effort as before — it resolves to an empty list on
  // failure, which is what the sidebar already falls back to.
  let reposPromise: Promise<RepoRow[]> = Promise.resolve([]);
  // Per-workspace settings read from the workspace's own .websidian/ on GitHub.
  // Initialised below once we have the ref; falls back to app defaults.
  let workspaceSettings = {
    settings: config.settings,
    appearance: config.appearance,
    keybindings: config.keybindings,
    defaultThemeSlug: config.defaultThemeSlug,
  };

  try {
    const access = await resolveRepoAccess(token, owner, repo);
    if (!access.ok) {
      // Repo exists but is not part of the user's GitHub App installation.
      error = { status: 403, message: "This workspace is not connected to the app." };
      notConnected = true;
      // The screen asks for a reload once access is granted, so the reload has
      // to read the grant from GitHub rather than the list cached just now.
      invalidateAllowedRepoIds(token);
    } else {
      readOnly = access.mode === "readonly";
      repoPrivate = access.meta.private;
      ref = access.meta.default_branch;

      // Started first and never awaited here, so it overlaps everything below
      // and the page does not wait for it at all.
      reposPromise = loadRepoRows(token);

      // The tree and the workspace's own settings both need nothing but the
      // ref, and neither needs the other — two round trips that used to be
      // taken one after the other.
      const [tree, settings] = await Promise.all([
        getTree(token, owner, repo, ref),
        // Best-effort; falls back to app defaults.
        loadWorkspaceAppSettings(
          token,
          owner,
          repo,
          ref,
          config.themes,
          {
            settings: config.settings,
            appearance: config.appearance,
            keybindings: config.keybindings,
          },
        ),
      ]);
      nodes = buildFileTree(tree.tree);
      treeSha = tree.sha;
      treeIncomplete = tree.truncated;
      workspaceSettings = settings;

      // First-open seeding: create `.workspace-md` in the workspace repo if it
      // isn't there yet (like Obsidian creating `.obsidian`), or rename the old
      // `.websidian` to it. Best-effort and idempotent — it no-ops once the
      // directory exists and never throws.
      // Skipped for read-only viewers: they can't (and mustn't) write.
      if (!readOnly) {
        await ensureWorkspaceConfig({
          token,
          owner,
          repo,
          branch: ref,
          meta: access.meta,
          entries: tree.tree,
          user: { login: jwt.githubLogin ?? null, id: jwt.githubId ?? null },
        });
      }
    }
  } catch (e) {
    error =
      e instanceof GithubError
        ? {
            // GitHub reports rate limiting as 403/429; flag it as 429 so the
            // view shows "try again" rather than a misleading permissions error.
            status: e.rateLimited ? 429 : e.status,
            message: e.message,
            retryAfterSeconds: e.retryAfterSeconds,
          }
        : { status: 500, message: "Failed to load repository." };
  }

  if (error) {
    // An expired GitHub token (valid cookie, but GitHub rejects the token) comes
    // back as a 401. Treat it like a lapsed session: re-authenticate in place
    // instead of dead-ending on an error with a "back to repositories" link.
    if (error.status === 401) {
      return <WorkspaceRelogin />;
    }

    // A repository with no commits is not a failure — it is a workspace
    // nobody has put anything in yet, and the thing it is missing is the thing
    // this app makes. GitHub says so with a 409; the words are matched too,
    // because a 409 from somewhere else should keep the ordinary message.
    const empty =
      error.status === 409 && /empty/i.test(error.message) && !readOnly && ref;

    // A rate limit is its own dead end — Home just re-runs these same reads and
    // hits the limit again. Keep the header for context, but hand the body to
    // the dedicated notice: a countdown and a sign-out, not a looping link.
    const body = empty ? (
      <EmptyRepo owner={owner} repo={repo} branch={ref} locale={await acceptedLocale()} />
    ) : notConnected ? (
      <RepoNotConnected
        fullName={`${owner}/${repo}`}
        settingsUrl={
          (await installationSettingsUrl(token, owner)) ??
          githubAppSettingsUrl(process.env.GITHUB_APP_SLUG)
        }
        locale={await acceptedLocale()}
      />
    ) : (
      error.status === 429 ? (
        <RateLimitNotice retryAfterSeconds={error.retryAfterSeconds} />
      ) : (
        <div className="flex flex-1 flex-col items-center justify-center gap-4 p-8">
          <p className="max-w-md rounded-md bg-red-50 p-4 text-center text-sm text-red-700 dark:bg-red-950/40 dark:text-red-300">
            {error.status === 404
              ? "This workspace was not found, or you don't have access to it."
              : error.status === 403
                ? "Access forbidden. This repository may not be connected to the GitHub App — open the app's settings on GitHub, grant it access to this repository, then reload."
                : error.message}
          </p>
          <ExitWorkspaceLink
            href="/"
            className="rounded-md border border-line px-4 py-2 text-sm text-ink-secondary hover:bg-fill-soft"
          >
            Home
          </ExitWorkspaceLink>
        </div>
      )
    );

    return (
      <div className="flex min-h-0 flex-1 flex-col">
        <header className="flex items-center justify-between gap-4 border-b border-line-subtle px-4 py-2.5">
          <div className="flex items-center gap-3">
            <ExitWorkspaceLink
              href="/"
              className="text-sm text-ink-dim hover:text-ink"
            >
              Home
            </ExitWorkspaceLink>
            <span className="font-medium text-ink-strong">
              {owner}/{repo}
            </span>
          </div>
        </header>
        {body}
      </div>
    );
  }

  return (
    <WorkspaceShell
      acceptLanguages={acceptLanguageTags((await headers()).get("accept-language"))}
      nodes={nodes}
      treeSha={treeSha}
      treeIncomplete={treeIncomplete}
      owner={owner}
      repo={repo}
      gitRef={ref}
      readOnly={readOnly}
      repoPrivate={repoPrivate}
      themes={config.themes.map((t) => ({ value: t.slug, label: t.label }))}
      defaultThemeSlug={workspaceSettings.defaultThemeSlug}
      settings={workspaceSettings.settings}
      defaultBaseColorScheme={workspaceSettings.appearance.baseColorScheme}
      defaultKeybindings={workspaceSettings.keybindings}
      reposPromise={reposPromise}
      user={
        session.user
          ? {
              name: session.user.name,
              image: session.user.image,
              githubLogin: session.user.githubLogin,
            }
          : undefined
      }
    >
      {children}
    </WorkspaceShell>
  );
}

/**
 * The repo list for the sidebar's top-level directories, and which of them the
 * GitHub App is actually installed on. Opening one it isn't is a 403, so the
 * switcher marks those rather than listing them as if they were the same
 * thing.
 *
 * Never rejects: the sidebar's existing fallback is an empty list (it still
 * shows the current repo), and this promise is handed to a client component
 * unawaited — a rejection would have nowhere to be caught.
 */
async function loadRepoRows(token: string): Promise<RepoRow[]> {
  try {
    // Independent reads: the repo list, and the installation allowlist used
    // only to mark them. If the allowlist can't be read, nothing is marked
    // (`undefined`) rather than everything being marked unreachable.
    const [all, allowed] = await Promise.all([
      listRepos(token),
      getAllowedRepoIds(token).catch(() => null),
    ]);
    return all
      .sort((a, b) => {
        const da = new Date(a.pushed_at ?? a.updated_at).getTime();
        const db = new Date(b.pushed_at ?? b.updated_at).getTime();
        return db - da;
      })
      .map((r) => ({
        owner: r.owner.login,
        repo: r.name,
        fullName: r.full_name,
        private: r.private,
        connected: allowed ? allowed.has(r.id) : undefined,
      }));
  } catch {
    return [];
  }
}

/**
 * The locale for a screen rendered outside the shell's provider.
 *
 * From `Accept-Language` rather than from `navigator`: this is a server
 * component, and a client one that asks the browser during render says English
 * on the server and Japanese on the client, which is a hydration mismatch in a
 * paragraph of prose.
 */
async function acceptedLocale(): Promise<Locale> {
  return resolveLocale("auto", acceptLanguageTags((await headers()).get("accept-language")));
}
