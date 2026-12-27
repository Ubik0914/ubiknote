"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";

import { NewRepoButton } from "@/components/new-repo-button";
import { RateLimitNotice } from "@/components/rate-limit-notice";
import { NoteSkeleton } from "@/components/skeletons";
import { readLastWorkspace } from "@/lib/workspace/last-workspace";
import { expiredSignInHref } from "@/lib/auth/callback-url";
import { repoToOpen, type ListedRepo } from "@/lib/github/pick-repo";
import { noteHref, workspaceRootHref } from "@/lib/workspace/workspace-ref";
import { BRAND } from "@/lib/branding";

/**
 * Client-side entry router for "/". Sends the user straight back into the
 * note they last had open — or that workspace's root if none was open — in
 * their most-recently-opened workspace (saved in localStorage, GitHub or the
 * local/IndexedDB one). With no saved workspace it opens their
 * most-recently-pushed GitHub repository instead — there is no separate
 * Repositories page any more (switching happens in the sidebar). When the
 * user has no repositories at all, it shows an install/create prompt in place.
 */
type State = "deciding" | "empty" | "none-connected" | "rate-limited" | "error";



export function RootRedirect({ installUrl: fallbackUrl }: { installUrl?: string | null }) {
  const router = useRouter();
  const [installUrl, setInstallUrl] = useState(fallbackUrl);
  const [state, setState] = useState<State>("deciding");
  const [retryAfter, setRetryAfter] = useState<number | undefined>(undefined);

  useEffect(() => {
    const last = readLastWorkspace();
    if (last) {
      const href = last.notePath
        ? noteHref(last.owner, last.repo, last.notePath)
        : workspaceRootHref(last.owner, last.repo);
      router.replace(href);
      return;
    }

    let cancelled = false;
    void (async () => {
      try {
        const res = await fetch("/api/github/repos");
        if (!res.ok) {
          // A GitHub rate limit (429) is a dead end here: reloading just hits
          // it again. Flag it — and keep the Retry-After GitHub sent — so the
          // view can count the wait down and offer a sign-out, not a Reload
          // that loops.
          if (!cancelled) {
            if (res.status === 429) {
              const header = Number(res.headers.get("retry-after"));
              setRetryAfter(Number.isFinite(header) && header > 0 ? header : undefined);
              setState("rate-limited");
            } else if (res.status === 401) {
              // Reloading would send the same rejected token again.
              window.location.assign(expiredSignInHref("/"));
            } else if (res.status === 403) {
              setState("none-connected");
            } else {
              setState("error");
            }
          }
          return;
        }
        const data = (await res.json()) as { repos?: ListedRepo[]; settingsUrl?: string | null };
        if (!cancelled && data.settingsUrl) setInstallUrl(data.settingsUrl);
        const repos = data.repos ?? [];
        if (repos.length === 0) {
          if (!cancelled) setState("empty");
          return;
        }
        // See lib/github/pick-repo.ts — the short version is that most of
        // this list is repos the App was never granted, and opening one of
        // those is an immediate 403.
        const first = repoToOpen(repos);
        if (!first) {
          if (!cancelled) setState("none-connected");
          return;
        }
        if (!cancelled) {
          router.replace(workspaceRootHref(first.owner.login, first.name));
        }
      } catch {
        if (!cancelled) setState("error");
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [router]);

  if (state === "empty") {
    return (
      <div className="flex flex-1 flex-col items-center justify-center gap-4 p-8 text-center">
        <p className="text-sm text-ink-muted">
          No repositories available to open.
        </p>
        <div className="flex flex-wrap items-center justify-center gap-3">
          <NewRepoButton />
          {installUrl && (
            <a
              href={installUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="rounded-md border border-line bg-surface px-3 py-1.5 text-xs font-medium text-ink-soft transition-colors hover:bg-fill-soft"
            >
              Add a repository on GitHub
            </a>
          )}
        </div>
      </div>
    );
  }

  // Repositories exist, but the App is on none of them. Landing anyone here
  // in a 403 would be technically accurate and practically useless: the fix is
  // on GitHub, so this says that and links straight to it.
  if (state === "none-connected") {
    return (
      <div className="flex flex-1 flex-col items-center justify-center gap-4 p-8 text-center">
        <div className="max-w-sm">
          <p className="text-sm text-ink-soft">
            No repository is connected to the GitHub App yet.
          </p>
          <p className="mt-1 text-xs text-ink-muted">
            {BRAND.name} can only open repositories you have granted it access to.
            Pick them on GitHub, then reload.
          </p>
        </div>
        <div className="flex flex-wrap items-center justify-center gap-3">
          {installUrl && (
            <a
              href={installUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="rounded-md bg-inverse px-3 py-1.5 text-xs font-medium text-on-inverse hover:bg-inverse-hover"
            >
              Grant access on GitHub
            </a>
          )}
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="rounded-md border border-line px-3 py-1.5 text-xs text-ink-secondary hover:bg-fill-soft"
          >
            Reload
          </button>
          <NewRepoButton />
        </div>
      </div>
    );
  }

  if (state === "rate-limited") {
    return <RateLimitNotice retryAfterSeconds={retryAfter} />;
  }

  if (state === "error") {
    return (
      <div className="flex flex-1 flex-col items-center justify-center gap-3 p-8 text-center text-sm text-ink-dim">
        <p>Could not load your workspaces.</p>
        <button
          type="button"
          onClick={() => window.location.reload()}
          className="rounded-md border border-line px-3 py-1.5 text-xs text-ink-secondary hover:bg-fill-soft"
        >
          Reload
        </button>
      </div>
    );
  }

  // "deciding": we're about to redirect into a workspace, which shows the same
  // NoteSkeleton in its own loading.tsx — so open on that skeleton for a
  // seamless hand-off instead of a bare "Opening…" flash.
  return (
    <main className="flex min-h-0 flex-1 flex-col overflow-hidden">
      <NoteSkeleton />
    </main>
  );
}
