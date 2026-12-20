// Workspace identity + URL helpers shared by the GitHub-backed workspace and the
// browser-only local workspace. Both reuse the same components (file tree, note
// view, command palette); this module is what lets those components tell the
// two apart and build the right links without knowing which backend they're on.
//
// The local workspace is addressed with a reserved owner/repo pair. Underscores are
// invalid in GitHub logins and repo owners, so `__local__` can never collide
// with a real GitHub workspace at `/workspace/<owner>/<repo>` — the detection below is
// therefore unambiguous.

export const LOCAL_OWNER = "__local__";
export const LOCAL_REPO = "__local__";
export const LOCAL_BRANCH = "__local__";

/** True when the given owner/repo identify the browser-only local workspace. */
export function isLocalWorkspace(owner: string, repo?: string): boolean {
  return owner === LOCAL_OWNER && (repo === undefined || repo === LOCAL_REPO);
}

/** Root URL of a workspace: `/local` for the local workspace, `/workspace/o/r` otherwise. */
export function workspaceRootHref(owner: string, repo: string): string {
  if (isLocalWorkspace(owner, repo)) return "/local";
  return `/workspace/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}`;
}

/** The workspace's kinds of note (components/types-screen.tsx, #892). */
export function typesHref(owner: string, repo: string): string {
  return `${workspaceRootHref(owner, repo)}/types`;
}

/** The workspace's protocols (components/protocols/protocols-screen.tsx). */
export function protocolsHref(owner: string, repo: string): string {
  return `${workspaceRootHref(owner, repo)}/protocols`;
}

/** The workspace's graph view (components/graph/graph-screen.tsx). */
export function graphHref(owner: string, repo: string): string {
  return `${workspaceRootHref(owner, repo)}/graph`;
}

/**
 * Everything before a note's own path: `/local/note/`, or
 * `/workspace/note/<owner>/<repo>/`.
 *
 * `note` sits in front of the owner and repo rather than after them, so every
 * note in the app — local or GitHub-backed — is under one `…/note/` prefix
 * that does not depend on whose workspace it is. The old shape put the marker
 * fourth, where nothing could key off it without first knowing the owner and
 * repo; the route at `app/workspace/[owner]/[repo]/note/` still answers and
 * redirects here, so links written before the move keep working.
 *
 * Exported because two places match the current URL against it rather than
 * building one (the file tree's "which note is open", the shell's route
 * guard), and a hand-rolled prefix in either of them is a prefix that can
 * drift from this.
 */
export function noteHrefPrefix(owner: string, repo: string): string {
  if (isLocalWorkspace(owner, repo)) return "/local/note/";
  return `/workspace/note/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/`;
}

/**
 * Every prefix a note of this workspace can currently be open at: the one
 * above, and the shape links were written in before `note` moved to the
 * front. The old one is still served (it is what the rewrite in
 * next.config.ts points at), so a bookmark from before the move stays on its
 * own URL rather than being redirected — which means anything deciding
 * "which note is open" from the address has to recognise both.
 *
 * Longest first, so matching takes the more specific one. Only `noteHref`
 * decides what a *new* link looks like.
 */
export function noteHrefPrefixes(owner: string, repo: string): string[] {
  if (isLocalWorkspace(owner, repo)) return ["/local/note/"];
  return [
    noteHrefPrefix(owner, repo),
    `${workspaceRootHref(owner, repo)}/note/`,
  ];
}

/** The note path an address names, or null when it names no note here. */
export function notePathFromHref(
  owner: string,
  repo: string,
  pathname: string,
): string | null {
  for (const prefix of noteHrefPrefixes(owner, repo)) {
    if (!pathname.startsWith(prefix)) continue;
    // Segment by segment, so an encoded slash stays inside its segment rather
    // than becoming a separator, and a malformed escape leaves that one
    // segment alone instead of throwing the whole path away.
    return pathname
      .slice(prefix.length)
      .split("/")
      .map((segment) => {
        try {
          return decodeURIComponent(segment);
        } catch {
          return segment;
        }
      })
      .join("/");
  }
  return null;
}

/** URL of a note within a workspace, path segments percent-encoded. */
export function noteHref(owner: string, repo: string, path: string): string {
  const encoded = path
    .split("/")
    .map((seg) => encodeURIComponent(seg))
    .join("/");
  return `${noteHrefPrefix(owner, repo)}${encoded}`;
}

/**
 * The same address, absolute: what a note's link has to be to survive being
 * pasted somewhere that is not this page.
 *
 * `origin` is given rather than read from `window`, so the caller is the one
 * saying which host it means and this stays a function of its arguments. A
 * trailing slash on the origin is dropped, since the href brings its own.
 */
export function absoluteNoteUrl(
  origin: string,
  owner: string,
  repo: string,
  path: string,
): string {
  return `${origin.replace(/\/+$/, "")}${noteHref(owner, repo, path)}`;
}
