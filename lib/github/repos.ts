import "server-only";

import { githubFetch, githubJson } from "./client";
import { getFileSha, putFileContent } from "./file";
import { GITHUB_WEB_URL } from "./hosts";
import type { GithubRepo } from "./types";
import { BRAND } from "@/lib/branding";

const REPOS_PER_PAGE = 100;
/**
 * A thousand repositories is already far past what the sidebar can usefully
 * show, and the loop must terminate even if GitHub keeps claiming a next page.
 */
const MAX_REPO_PAGES = 10;

/**
 * Whether a GitHub `Link` header offers a next page (RFC 8288: a
 * comma-separated list of `<url>; rel="next"` parts).
 *
 * Only the *existence* of the next page is taken from the header — the URL in
 * it is not followed. The next request is built from our own GITHUB_API_URL
 * and page number instead, so a response can never redirect these reads at
 * another host.
 */
export function hasNextPage(link: string | null | undefined): boolean {
  if (!link) return false;
  return link.split(",").some((part) => /;\s*rel\s*=\s*"?next"?/i.test(part));
}

/**
 * Lists repositories the authenticated user can access via the GitHub App
 * installation (owner + collaborator), most-recently-updated first.
 * With a GitHub App user token the results are automatically limited to repos
 * where the App is installed, so private repos outside the installation are
 * never exposed even if the token is compromised.
 *
 * Paginated. This used to read one page of 100 and stop, so someone with more
 * than a hundred repositories simply could not see the rest in the sidebar or
 * the workspace switcher — and, because the list is sorted by last push, the
 * ones missing were the ones they had not touched recently rather than an
 * obvious tail.
 */
export async function listRepos(token: string): Promise<GithubRepo[]> {
  const all: GithubRepo[] = [];
  for (let page = 1; page <= MAX_REPO_PAGES; page++) {
    const res = await githubFetch(
      token,
      `/user/repos?per_page=${REPOS_PER_PAGE}&page=${page}&sort=updated&affiliation=owner,collaborator,organization_member`,
    );
    all.push(...((await res.json()) as GithubRepo[]));
    if (!hasNextPage(res.headers.get("link"))) break;
  }
  return all;
}

export type CreateRepoInput = {
  name: string;
  description?: string;
  private: boolean;
};

/**
 * Creates a new repository for the authenticated user to use as a workspace.
 * `auto_init` seeds an initial commit (README) so the repo has a default
 * branch and a readable tree immediately — an empty repo has neither and the
 * workspace view would otherwise have nothing to load.
 */
export async function createRepo(
  token: string,
  input: CreateRepoInput,
): Promise<GithubRepo> {
  return githubJson<GithubRepo>(token, "/user/repos", {
    method: "POST",
    body: {
      name: input.name,
      description: input.description || undefined,
      private: input.private,
      auto_init: true,
    },
  });
}

type UserInstallation = {
  id: number;
  account: { login: string } | null;
  repository_selection?: "all" | "selected";
  html_url?: string;
};

/**
 * The page where the user chooses which repositories the App may open: the
 * settings of their own installation, as GitHub gives it. GITHUB_APP_SLUG can
 * only point at the App by the name it had when the variable was set, and a
 * renamed App leaves that link on a 404.
 *
 * Null when the App is installed nowhere yet, or GitHub can't say.
 */
export async function installationSettingsUrl(
  token: string,
  owner?: string,
): Promise<string | null> {
  try {
    const { installations } = await githubJson<{ installations: UserInstallation[] }>(
      token,
      "/user/installations?per_page=100",
    );
    const own = owner?.toLowerCase();
    const installation = own
      ? installations.find((i) => i.account?.login.toLowerCase() === own)
      : installations[0];
    const url = installation?.html_url;
    return url?.startsWith(`${GITHUB_WEB_URL}/`) ? url : null;
  } catch {
    return null;
  }
}

/**
 * Attaches a just-created repository to the user's GitHub App installation so
 * the server-side allowlist (`checkRepoAccess`) recognizes it immediately.
 *
 * When the installation is scoped to "only select repositories", a repo created
 * via `POST /user/repos` is NOT part of the installation, so opening it as a
 * workspace is rejected with a 403 until the user adds it by hand. This adds it for
 * them via `PUT /user/installations/{id}/repositories/{repo_id}` (allowed
 * because the creator has admin on the new repo).
 *
 * Best-effort by design: it returns when no installation matches the repo owner
 * and the PUT is a no-op / error for "all repositories" installations (where
 * access already works). Callers MUST treat failures as non-fatal — the repo
 * has already been created.
 */
export async function addRepoToInstallation(
  token: string,
  repo: GithubRepo,
): Promise<void> {
  const { installations } = await githubJson<{
    installations: UserInstallation[];
  }>(token, "/user/installations?per_page=100");

  const owner = repo.owner.login.toLowerCase();
  const installation = installations.find(
    (i) => i.account?.login.toLowerCase() === owner,
  );
  // An App granted every repository already has this one; there is nothing to add.
  if (!installation || installation.repository_selection === "all") return;

  await githubFetch(
    token,
    `/user/installations/${installation.id}/repositories/${repo.id}`,
    { method: "PUT" },
  );
}

/** Starter README seeded into a newly created workspace. */
function workspaceReadme(name: string): string {
  return `# ${name}

Welcome to your new workspace. This repository is managed with **${BRAND.name}** —
an Obsidian-style Markdown editor for GitHub.

## Getting started

- Use **New note** to create a Markdown (\`.md\`) note. Notes are committed
  straight to this repository.
- Organize notes into folders; the sidebar mirrors the repository tree.
- This README is just another note — edit it any time.

Happy note-taking!
`;
}

/**
 * Replaces the bare README that `auto_init` creates with a friendly starter
 * page, so a freshly created workspace opens with usable content instead of a lone
 * heading.
 *
 * Best-effort: the repo already has a default README, so any failure here is
 * non-fatal. In the brief window where the just-created blob is not yet
 * readable, `getFileSha` returns null and we leave the default in place rather
 * than risk a create/update conflict.
 */
export async function seedWorkspaceReadme(
  token: string,
  repo: GithubRepo,
): Promise<void> {
  const owner = repo.owner.login;
  const branch = repo.default_branch;
  const sha = await getFileSha(token, owner, repo.name, "README.md", branch);
  if (!sha) return;

  await putFileContent(
    token,
    owner,
    repo.name,
    "README.md",
    workspaceReadme(repo.name),
    "Seed workspace README",
    branch,
    sha,
  );
}
