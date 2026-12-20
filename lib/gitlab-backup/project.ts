/**
 * The GitLab project a workspace is backed up to, parsed from what the user
 * pastes into the settings field.
 *
 * Pure, so the rules can be proved without a GitLab: what a project URL is
 * allowed to look like, what it is not allowed to carry, and the Git URL the
 * transfer talks to.
 *
 * The one rule that is a security rule rather than a tidiness rule: a project
 * URL may never carry credentials. `https://oauth2:glpat-…@gitlab.com/me/x`
 * is a perfectly ordinary thing to paste — it is what half the GitLab
 * documentation shows — and accepting it would write a token into a settings
 * field, an audit line and, eventually, a URL in an error message. It is
 * refused with a message that says why, instead of being quietly stripped:
 * someone who pasted a token somewhere needs to know they did.
 */

export type GitlabProject = {
  /** `https://gitlab.com` — scheme and host, no trailing slash. */
  origin: string;
  /** `group/subgroup/project`, no leading or trailing slash, no `.git`. */
  path: string;
  /** What the audit line records. Host-qualified, so two GitLabs differ. */
  projectId: string;
  /** What Git talks to. */
  gitUrl: string;
};

export type ProjectProblem =
  | "empty"
  | "not-a-url"
  | "credentials-in-url"
  | "insecure-scheme"
  | "no-project-path";

export type ParsedProject =
  | { ok: true; project: GitlabProject }
  | { ok: false; problem: ProjectProblem };

/**
 * Loopback is allowed over plain http, and nothing else is.
 *
 * Same carve-out, for the same reason, as the consent screen's `form-action`
 * (see next.config.ts): there is no certificate for 127.0.0.1, so a GitLab
 * running on the machine — or the stand-in the tests use — can only be http.
 * Everything that leaves the machine must be https, because the token travels
 * in an Authorization header on every request.
 */
function schemeAllowed(url: URL): boolean {
  if (url.protocol === "https:") return true;
  if (url.protocol !== "http:") return false;
  return url.hostname === "127.0.0.1" || url.hostname === "localhost" || url.hostname === "[::1]";
}

export function parseGitlabProject(input: string): ParsedProject {
  const raw = input.trim();
  if (!raw) return { ok: false, problem: "empty" };

  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return { ok: false, problem: "not-a-url" };
  }

  // Scheme first, then credentials. `ssh://git@gitlab.com/…` carries a
  // username that is not a secret — `git` — so checking credentials first
  // would accuse someone of pasting a token when they pasted the SSH URL.
  // Nothing is lost by the order: a rejected scheme never reaches the store
  // either way, and a token in an https URL is still caught below.
  if (!schemeAllowed(url)) return { ok: false, problem: "insecure-scheme" };
  if (url.username || url.password) {
    return { ok: false, problem: "credentials-in-url" };
  }

  const path = url.pathname
    .replace(/^\/+/, "")
    .replace(/\/+$/, "")
    .replace(/\.git$/i, "");
  // A project lives at group/project at the shallowest; a bare host is the
  // instance, not a project.
  if (!path || !path.includes("/")) return { ok: false, problem: "no-project-path" };

  const origin = `${url.protocol}//${url.host}`;
  return {
    ok: true,
    project: {
      origin,
      path,
      projectId: `${url.host}/${path}`,
      gitUrl: `${origin}/${path}.git`,
    },
  };
}

/** What the settings screen shows back. Never the token, never the Git URL. */
export function describeProject(project: GitlabProject): string {
  return project.projectId;
}

/**
 * The project's page, for the link in the settings.
 *
 * Built from the parsed parts rather than echoing what was typed: whatever
 * the user pasted has been through `parseGitlabProject`, so this cannot carry
 * a credential, a `.git` suffix, a query or a fragment. It is the web URL, not
 * `gitUrl` — that one is for the transport and ends in `.git`.
 */
export function projectWebUrl(project: GitlabProject): string {
  return `${project.origin}/${project.path}`;
}
