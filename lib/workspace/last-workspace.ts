// Client-side persistence of the most-recently-opened workspace (and note
// within it) so the root route ("/") — and the local workspace's own root —
// can send the user straight back into it. These helpers only touch
// localStorage and must be called from the browser.

export const LAST_WORKSPACE_KEY = "vaulter:last-vault";

/**
 * Which *side* the user was last on, mirrored into a cookie so the server can
 * see it.
 *
 * "/" has to send someone back where they were, and where they were may be
 * the local workspace, which only exists in this browser. localStorage is the
 * record of that, and the server cannot read it — so "/" would have to render,
 * hydrate and then redirect, which costs a flash on every visit and turns the
 * site's root from a redirect into an indexable blank page.
 *
 * This cookie carries the one bit the server actually needs: local or GitHub.
 * Deliberately not the repository or the note path — those are the names the
 * rest of the app is careful never to put anywhere they would be sent on every
 * request (see the audit-log rules in the README). The names stay in
 * localStorage, read by the client once it is on the right side.
 *
 * A visitor who has never opened a workspace has no cookie, so "/" keeps
 * redirecting straight to the docs the way it always did.
 */
export const LAST_BACKEND_COOKIE = "wsd-last-backend";

export type LastBackend = "local" | "github";

export type LastWorkspace = {
  owner: string;
  repo: string;
  /** The note open within that workspace, if any — undefined at its root. */
  notePath?: string;
};

/** Reads the cookie's value out of a `Cookie:` header value. Pure, so the
 * server route and its tests can share it. Anything unrecognised is `null`. */
export function parseLastBackend(value: string | undefined | null): LastBackend | null {
  return value === "local" || value === "github" ? value : null;
}

/** Read the saved workspace, or null if none / storage is unavailable or corrupt. */
export function readLastWorkspace(): LastWorkspace | null {
  try {
    const raw = window.localStorage.getItem(LAST_WORKSPACE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<LastWorkspace>;
    if (
      typeof parsed.owner === "string" &&
      typeof parsed.repo === "string" &&
      parsed.owner &&
      parsed.repo
    ) {
      return {
        owner: parsed.owner,
        repo: parsed.repo,
        notePath: typeof parsed.notePath === "string" ? parsed.notePath : undefined,
      };
    }
  } catch {
    // Ignore unavailable/corrupt storage.
  }
  return null;
}

/**
 * Persist the currently-open workspace (and note, if one is open). Includes
 * the local (IndexedDB) workspace — its root and note routes only need
 * `owner`/`repo` to resolve to the reserved local sentinel, which
 * `workspaceRootHref`/`noteHref` already handle. Failures (private mode,
 * quota) are ignored.
 */
export function writeLastWorkspace(v: LastWorkspace, backend: LastBackend): void {
  try {
    window.localStorage.setItem(LAST_WORKSPACE_KEY, JSON.stringify(v));
  } catch {
    // Ignore storage failures (private mode, quota exceeded, etc.).
  }
  // `Lax` because the only thing that reads it is a top-level GET of "/".
  // A year, because the point is to still know on a visit months later.
  try {
    document.cookie = `${LAST_BACKEND_COOKIE}=${backend}; path=/; max-age=31536000; samesite=lax`;
  } catch {
    // Ignore (a document without cookie access).
  }
}

/**
 * Forget the saved workspace. Call this on an *explicit* exit to the repository
 * list so the root route ("/") stops sending the user back into the workspace they
 * just left. Storage failures are ignored.
 */
export function clearLastWorkspace(): void {
  try {
    window.localStorage.removeItem(LAST_WORKSPACE_KEY);
  } catch {
    // Ignore storage failures (private mode, etc.).
  }
  try {
    document.cookie = `${LAST_BACKEND_COOKIE}=; path=/; max-age=0; samesite=lax`;
  } catch {
    // Ignore.
  }
}
