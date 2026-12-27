import {
  addRepoToInstallation,
  createRepo,
  installationSettingsUrl,
  listRepos,
  seedWorkspaceReadme,
} from "@/lib/github/repos";
import { GithubError } from "@/lib/github/client";
import { githubAppSettingsUrl } from "@/lib/github/hosts";
import { githubErrorResponse } from "@/lib/github/errors";
import { withWorkspaceRoute } from "@/lib/security/route";
import { getAllowedRepoIds, invalidateAllowedRepoIds } from "@/lib/security/repo-access";

// Lists the signed-in user's accessible repositories. Server-side only.
//
// Each repo carries `connected`: whether the GitHub App is installed on it,
// and so whether opening it works at all. `/user/repos` answers a much larger
// question — everything this person owns, collaborates on, or reaches through
// an org — and opening one the App was never granted is an immediate 403. A
// caller picking a repo for the user (see components/root-redirect.tsx) has to
// be able to tell the difference.
//
// Best-effort: when the installation list itself can't be read, `connected` is
// left off every repo rather than guessed, and callers fall back to treating
// the list as unknown rather than as all-disconnected.
//
// No one repository is the target here, so `access: "none"`: session and
// token are the wrapper's (lib/security/route.ts, #470).
export const GET = withWorkspaceRoute({ access: "none" }, async ({ token }) => {
  try {
    const repos = await listRepos(token);
    let allowed: Set<number> | null = null;
    try {
      allowed = await getAllowedRepoIds(token);
    } catch {
      allowed = null;
    }
    // With nothing to open, the caller sends the person to GitHub to grant
    // access, so it needs the page that does that.
    const openable = allowed ? repos.some((r) => allowed.has(r.id)) : repos.length > 0;
    return Response.json({
      repos: allowed ? repos.map((r) => ({ ...r, connected: allowed.has(r.id) })) : repos,
      ...(openable ? {} : { settingsUrl: await installationSettingsUrl(token) }),
    });
  } catch (error) {
    return githubErrorResponse(error);
  }
});

// GitHub allows alphanumerics plus `-`, `_`, `.`; it also rejects names that
// are only dots. Validate up front so we surface a clear message instead of a
// raw 422 from the API.
const REPO_NAME_RE = /^[A-Za-z0-9._-]+$/;
const MAX_NAME_LENGTH = 100;
const MAX_DESCRIPTION_LENGTH = 350;

// Creating a repository is a write, so it shares the per-user write budget and
// the same-origin guard with the other mutating routes.
const WRITE_LIMIT = 30;
const WRITE_WINDOW_MS = 60_000;

type CreateBody = {
  name?: string;
  description?: string;
  private?: boolean;
};

// Creates a new repository to use as a workspace. Server-side only.
// The repository does not exist yet, so there is nothing to check access to:
// same origin, session, token and the write budget are the wrapper's.
export const POST = withWorkspaceRoute<CreateBody>(
  {
    access: "none",
    target: "body",
    rateLimit: { prefix: "write", limit: WRITE_LIMIT, windowMs: WRITE_WINDOW_MS },
  },
  async ({ token, body, audit }) => {
    const name = typeof body.name === "string" ? body.name.trim() : "";
    if (!name || name.length > MAX_NAME_LENGTH || !REPO_NAME_RE.test(name)) {
      return Response.json(
        {
          error:
            "Repository name is required and may only contain letters, numbers, hyphens, underscores and dots.",
        },
        { status: 400 },
      );
    }

    const description =
      typeof body.description === "string"
        ? body.description.trim().slice(0, MAX_DESCRIPTION_LENGTH)
        : "";

    try {
      const repo = await createRepo(token, {
        name,
        description,
        private: body.private === true,
      });

      // Make the repo usable straight away: attach it to the installation (a
      // no-op for "all repositories" installations) and seed a starter README.
      // The repo already exists, so these are best-effort — failures here must
      // not become an error response.
      const [attach, seed] = await Promise.allSettled([
        addRepoToInstallation(token, repo),
        seedWorkspaceReadme(token, repo),
      ]);
      if (attach.status === "rejected") {
        console.error("Failed to attach new repo to GitHub App installation", attach.reason);
      }
      if (seed.status === "rejected") {
        console.error("Failed to seed workspace README", seed.reason);
      }
      // Drop the cached allowlist so the workspace view recognizes the repo without
      // waiting out the cache TTL.
      invalidateAllowedRepoIds(token);

      audit({
        repo_id: repo.id,
        repo_full_name: repo.full_name,
        op: "create-repo",
        branch: repo.default_branch,
        repo_name: repo.name,
      });

      return Response.json({ repo }, { status: 201 });
    } catch (error) {
      // The person only sees a summary, so what GitHub said is kept here.
      console.error("Failed to create repository", {
        status: error instanceof GithubError ? error.status : undefined,
        message: error instanceof Error ? error.message : String(error),
      });
      // The generic 403 copy talks about the App not being connected to "this
      // repository" — which reads as nonsense here, where the repository is the
      // thing that failed to come into existence. Creating one needs the App's
      // `Administration: Read & write` permission (see README, GitHub App
      // setup), and a permission added after the fact only takes effect once the
      // installation accepts it and the user signs in again for a token that
      // carries it. Say that instead.
      if (error instanceof GithubError && error.status === 403 && !error.rateLimited) {
        return Response.json(
          {
            error:
              "GitHub refused to create the repository. The GitHub App needs the " +
              '"Administration: Read & write" permission, and if it was added ' +
              "recently, the installation has to accept the updated permissions — " +
              "then sign out and back in.",
            settingsUrl:
              (await installationSettingsUrl(token)) ??
              githubAppSettingsUrl(process.env.GITHUB_APP_SLUG),
          },
          { status: 403 },
        );
      }
      return githubErrorResponse(error);
    }
  },
);
