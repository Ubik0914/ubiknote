import type { GithubRepo } from "@/lib/github/types";

/** A repo as `/api/github/repos` returns it. */
export type ListedRepo = GithubRepo & {
  /**
   * Whether the GitHub App is installed on it. Absent when the installation
   * list itself couldn't be read, which is a different thing from `false`.
   */
  connected?: boolean;
};

/**
 * Which repository to open for someone who has not chosen one — the root
 * route's decision when there is no saved workspace.
 *
 * The list is everything the user can see on GitHub: what they own, what they
 * collaborate on, what their orgs expose. The app can only open the ones the
 * GitHub App was installed on; the rest answer 403 the moment they load. So
 * the old rule — most-recently-pushed of all of them — walked people straight
 * into that 403, and the more repos someone had, the likelier it was.
 *
 * Narrow to what can actually open, then take the most recently pushed.
 * Returns undefined when nothing qualifies, which is a state to explain (go
 * grant access on GitHub) rather than a repo to try.
 *
 * When `connected` is absent everywhere, the installation list couldn't be
 * read. Every repo becomes a candidate again: a failed side-check should not
 * be able to say "you have no repositories".
 */
export function repoToOpen(repos: ListedRepo[]): ListedRepo | undefined {
  const known = repos.some((r) => r.connected !== undefined);
  const candidates = known ? repos.filter((r) => r.connected) : repos;
  return [...candidates].sort((a, b) => {
    const da = new Date(a.pushed_at ?? a.updated_at).getTime();
    const db = new Date(b.pushed_at ?? b.updated_at).getTime();
    return db - da;
  })[0];
}
