"use client";

import { emitToast } from "@/components/toast";
import { useState } from "react";
import { createPortal } from "react-dom";

import { useModalFocusTrap } from "@/components/modal";
import { Toggle } from "@/components/toggle";
import { expiredSignInHref, redirectToLoginExpired } from "@/lib/auth/callback-url";
import type { GithubRepo } from "@/lib/github/types";
import { browserLanguages, resolveLocale, translate } from "@/lib/i18n/locale";

// GitHub's own client-side rule for repo names; mirrored server-side too.
const REPO_NAME_RE = /^[A-Za-z0-9._-]+$/;

export function NewRepoButton() {
  const [open, setOpen] = useState(false);

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="rounded-md bg-blue-600 px-3 py-1.5 text-xs font-medium text-white transition-colors hover:bg-blue-700 dark:bg-blue-500 dark:hover:bg-blue-400"
      >
        + New repository
      </button>
      {open && (
        <NewRepoDialog
          onClose={() => setOpen(false)}
          onCreated={(repo) => {
            setOpen(false);
            // Full page reload (not a soft navigation): GitHub needs a moment to
            // surface a freshly created repo to the App installation, so a hard
            // load avoids landing on stale tree/access data.
            window.location.href = `/workspace/${encodeURIComponent(
              repo.owner.login,
            )}/${encodeURIComponent(repo.name)}`;
          }}
        />
      )}
    </>
  );
}

export function NewRepoDialog({
  onClose,
  onCreated,
}: {
  onClose: () => void;
  onCreated: (repo: GithubRepo) => void;
}) {
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [isPrivate, setIsPrivate] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [settingsUrl, setSettingsUrl] = useState<string | null>(null);
  const dialogRef = useModalFocusTrap(() => { if (!submitting) onClose(); });

  const trimmed = name.trim();
  const nameValid = trimmed.length > 0 && REPO_NAME_RE.test(trimmed);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!nameValid || submitting) return;
    setSubmitting(true);
    try {
      const res = await fetch("/api/github/repos", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: trimmed,
          description: description.trim(),
          private: isPrivate,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        repo?: GithubRepo;
        error?: string;
        settingsUrl?: string;
      };
      if (!res.ok || !data.repo) {
        if (res.status === 401) {
          redirectToLoginExpired();
          return;
        }
        // Refused for want of a permission: trying again cannot help, so the
        // dialog leads to where it is granted.
        if (res.status === 403 && data.settingsUrl) {
          setSettingsUrl(data.settingsUrl);
          setSubmitting(false);
          return;
        }
        emitToast("error", data.error ?? "Failed to create repository.");
        setSubmitting(false);
        return;
      }
      onCreated(data.repo);
    } catch {
      emitToast("error", "Network error. Please try again.");
      setSubmitting(false);
    }
  }

  if (typeof document === "undefined") return null;
  return createPortal(
    <div
      className="wsd-glass-scrim fixed inset-0 z-[70] flex items-start justify-center p-4 pt-[15vh]"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && !submitting) onClose();
      }}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-label="Create a new repository"
        className="wsd-glass wsd-glass-thick wsd-glass-lift w-full max-w-md rounded-xl border p-5"
      >
        <p className="mb-1 text-sm font-medium text-ink-strong">
          New repository
        </p>
        <p className="mb-4 text-xs text-ink-muted">
          Creates a repository on GitHub (seeded with a README) and opens it as
          a workspace.
        </p>

        <form onSubmit={submit} className="space-y-4">
          <div>
            <label
              htmlFor="new-repo-name"
              className="block text-xs font-medium text-ink-soft"
            >
              Name
            </label>
            <input
              id="new-repo-name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="my-notes"
              autoComplete="off"
              spellCheck={false}
              className="mt-1 w-full rounded-md border border-line bg-surface-raised px-3 py-2 text-sm text-ink outline-none focus:border-blue-400"
            />
            {trimmed.length > 0 && !nameValid && (
              <p className="mt-1 text-xs text-red-600 dark:text-red-400">
                Only letters, numbers, hyphens, underscores and dots are
                allowed.
              </p>
            )}
          </div>

          <div>
            <label
              htmlFor="new-repo-description"
              className="block text-xs font-medium text-ink-soft"
            >
              Description{" "}
              <span className="font-normal text-ink-quiet">(optional)</span>
            </label>
            <input
              id="new-repo-description"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="My personal knowledge base"
              autoComplete="off"
              className="mt-1 w-full rounded-md border border-line bg-surface-raised px-3 py-2 text-sm text-ink outline-none focus:border-blue-400"
            />
          </div>

          <label className="flex items-center justify-between gap-3">
            <span className="min-w-0">
              <span className="block text-xs font-medium text-ink-soft">
                Private
              </span>
              <span className="block text-xs text-ink-quiet">
                Only you and people you grant access can see it.
              </span>
            </span>
            <Toggle checked={isPrivate} onChange={setIsPrivate} />
          </label>

          {settingsUrl && <PermissionNeeded settingsUrl={settingsUrl} />}

          <div className="flex gap-2 pt-1">
            <button
              type="button"
              onClick={onClose}
              disabled={submitting}
              className="flex-1 rounded-md border border-line px-3 py-3 text-sm text-ink-secondary hover:bg-fill-soft disabled:opacity-50 md:py-1.5 md:text-xs"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={!nameValid || submitting}
              className="flex-1 rounded-md bg-blue-600 px-3 py-3 text-sm font-medium text-white hover:bg-blue-700 disabled:opacity-50 md:py-1.5 md:text-xs dark:bg-blue-500 dark:hover:bg-blue-400"
            >
              {submitting ? "Creating…" : "Create repository"}
            </button>
          </div>
        </form>
      </div>
    </div>,
    document.body,
  );
}

/**
 * GitHub refused to create the repository. The token in this session was
 * issued before the permission was accepted, so signing in again is the second
 * half of the fix. Rendered only after a press, so reading the browser's
 * language here cannot disagree with the server.
 */
function PermissionNeeded({ settingsUrl }: { settingsUrl: string }) {
  const locale = resolveLocale("auto", browserLanguages());
  const link = "rounded-md border border-line px-3 py-1.5 text-xs text-ink-secondary hover:bg-fill-soft";
  return (
    <div role="alert" className="space-y-2">
      <p className="text-xs text-red-600 dark:text-red-400">
        {translate(locale, "newRepo.forbidden")}
      </p>
      <div className="flex flex-wrap gap-2">
        <a href={settingsUrl} target="_blank" rel="noopener noreferrer" className={link}>
          {translate(locale, "newRepo.openSettings")}
        </a>
        <a href={expiredSignInHref("/")} className={link}>
          {translate(locale, "newRepo.signIn")}
        </a>
      </div>
    </div>
  );
}
