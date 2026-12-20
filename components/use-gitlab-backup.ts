"use client";

import { useEffect, useRef } from "react";

/**
 * The daily trigger for the GitLab 退避コピー.
 *
 * Fired from the client, once, after the workspace has opened — which is the
 * specification's "the first time you reach the repository today" and also the
 * only moment the credential exists, since it is a cookie on the user's own
 * request.
 *
 * Three things it deliberately does not do:
 *
 * - **It does not block anything.** No await on the render path, no state the
 *   UI reads. A copy that fails, hangs or 500s leaves the editor exactly as it
 *   was, and a note save never waits on it.
 * - **It does not decide whether to run.** The server does, from the JST day,
 *   the repository id and the head SHA (lib/gitlab-backup/policy.ts). The
 *   client only says "a workspace was opened"; a client-side guess would be
 *   wrong across devices and across a clock the user can change.
 * - **It does not retry.** One attempt per mount. A failure is reported on the
 *   settings screen, and the next visit is the next attempt — retrying a
 *   push loop in a background tab is how a rate limit gets spent.
 *
 * The per-mount ref is not the de-duplication; the server's day key is. It
 * only stops React's development double-invoke from sending two requests.
 */
export function useGitlabBackup({
  owner,
  repo,
  /** False for the local workspace and for a read-only viewer. */
  enabled,
}: {
  owner: string;
  repo: string;
  enabled: boolean;
}): void {
  const fired = useRef("");

  useEffect(() => {
    if (!enabled) return;
    const key = `${owner}/${repo}`;
    if (fired.current === key) return;
    fired.current = key;

    // After the first paint and after the workspace's own requests: this is
    // the least important thing happening on this page.
    const timer = setTimeout(() => {
      void fetch("/api/workspace/gitlab-backup", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ owner, repo, action: "run" }),
        keepalive: true,
      }).catch(() => {
        // Nothing to do and nowhere to say it: the settings screen reads the
        // recorded state, and the user is here to write notes.
      });
    }, 2_000);

    return () => clearTimeout(timer);
  }, [owner, repo, enabled]);
}
