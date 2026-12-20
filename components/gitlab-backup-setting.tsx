"use client";

import { useCallback, useEffect, useState } from "react";

import { useT } from "@/components/i18n";
import { SpinnerIcon } from "@/components/note-view-icons";
import { GitHubIcon, GitlabIcon } from "@/components/workspace-icons";
import type { BackupState } from "@/lib/gitlab-backup/policy";

/**
 * The GitLab 退避コピー settings, in the Files tab beside Sharing — both are
 * repository-level settings on a GitHub workspace you can write to. Written
 * up for the user at /docs/gitlab-backup (docs/gitlab-backup.md).
 *
 * The token is write-only. It goes up once and never comes back — the state
 * this renders is what the server will say about a registration, and the
 * server has no shape to put a token in. So the field shows 「登録済み」 and
 * offers to replace or forget, never to reveal.
 */

type Status = {
  registered: boolean;
  project: string | null;
  projectUrl: string | null;
  source: { fullName: string; url: string } | null;
  state: BackupState | null;
};

/** A repository, named and clickable. Both ends of the copy are one of these. */
function RepoLink({ href, label }: { href: string; label: string }) {
  return (
    <a
      href={href}
      target="_blank"
      rel="noreferrer"
      className="truncate text-ink-soft underline-offset-2 hover:underline"
    >
      {label}
    </a>
  );
}

export function GitlabBackupSetting({ owner, repo }: { owner: string; repo: string }) {
  const t = useT();
  const [status, setStatus] = useState<Status | null>(null);
  const [projectUrl, setProjectUrl] = useState("");
  const [token, setToken] = useState("");
  const [busy, setBusy] = useState<null | "save" | "run" | "forget">(null);
  const [problem, setProblem] = useState<string | null>(null);

  const load = useCallback(async () => {
    const res = await fetch(
      `/api/workspace/gitlab-backup?owner=${encodeURIComponent(owner)}&repo=${encodeURIComponent(repo)}`,
    );
    if (!res.ok) return null;
    return (await res.json()) as Status;
  }, [owner, repo]);

  // `alive` rather than calling `load` straight from the effect: the same
  // pattern the local workspace's loader uses, and it keeps the state write
  // off the effect's synchronous path.
  useEffect(() => {
    let alive = true;
    void (async () => {
      const next = await load();
      if (alive && next) setStatus(next);
    })();
    return () => {
      alive = false;
    };
  }, [load]);

  const reload = useCallback(async () => {
    const next = await load();
    if (next) setStatus(next);
  }, [load]);

  async function post(body: Record<string, unknown>, which: NonNullable<typeof busy>) {
    setBusy(which);
    setProblem(null);
    try {
      const res = await fetch("/api/workspace/gitlab-backup", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ owner, repo, ...body }),
      });
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) setProblem(data.error ?? "failed");
      await reload();
    } finally {
      setBusy(null);
    }
  }

  async function forget() {
    setBusy("forget");
    try {
      await fetch(
        `/api/workspace/gitlab-backup?owner=${encodeURIComponent(owner)}&repo=${encodeURIComponent(repo)}`,
        { method: "DELETE" },
      );
      setProjectUrl("");
      setToken("");
      await reload();
    } finally {
      setBusy(null);
    }
  }

  const state = status?.state;
  const input =
    "w-full rounded-md border border-line bg-transparent px-2 py-1.5 text-sm outline-none focus:border-blue-400";

  return (
    <div className="flex w-full flex-col gap-2 px-2 py-2 text-sm">
      {/* The explanation sits above the form, full width, rather than beside
          it: at a desktop width a label column turns four lines of prose into
          a column of two-word lines next to an input nobody is reading yet. */}
      <p className="text-xs text-ink-muted">
        {t("gitlabBackup.description")}
      </p>
      {/* Where the token goes, and what "forget" does not do. Said on the
          screen rather than only in the docs: it is the one thing about this
          feature that cannot be undone later. */}
      <p className="text-xs text-ink-faint">
        {t("gitlabBackup.storage")}
      </p>
      {/* Which repository is being copied, said before anything else: the
          settings live inside one workspace, but a token and a project URL on
          screen with no repository named is a sentence missing its subject. */}
      {status?.source && (
        <div className="flex min-w-0 items-center gap-1.5 text-xs">
          <GitHubIcon />
          <RepoLink href={status.source.url} label={status.source.fullName} />
        </div>
      )}
      {status?.registered ? (
        <>
          <div className="flex min-w-0 flex-wrap items-center gap-2">
            <span className="flex min-w-0 items-center gap-1.5">
              <GitlabIcon />
              {status.projectUrl ? (
                <RepoLink href={status.projectUrl} label={status.project ?? ""} />
              ) : (
                <span className="text-ink-soft">{status.project}</span>
              )}
            </span>
            <span className="rounded-full bg-emerald-500/15 px-2 py-0.5 text-[11px] text-emerald-700 dark:text-emerald-400">
              {t("gitlabBackup.registered")}
            </span>
          </div>
          <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-xs text-ink-muted">
            <dt>{t("gitlabBackup.lastSuccess")}</dt>
            <dd className="font-mono">{state?.lastSuccessAt ?? "—"}</dd>
            <dt>{t("gitlabBackup.sourceSha")}</dt>
            <dd className="font-mono">{state?.lastSourceSha?.slice(0, 12) ?? "—"}</dd>
            <dt>{t("gitlabBackup.backupSha")}</dt>
            <dd className="font-mono">{state?.lastBackupSha?.slice(0, 12) ?? "—"}</dd>
          </dl>
          {state?.lastFailure && (
            <p className="rounded-md bg-red-500/10 px-2 py-1 text-xs text-red-700 dark:text-red-400">
              {t(`gitlabBackup.failure.${state.lastFailure.reason}` as never)}
              {state.lastFailure.detail ? ` — ${state.lastFailure.detail}` : ""}
            </p>
          )}
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => post({ action: "run" }, "run")}
              disabled={busy !== null}
              className="flex items-center gap-1.5 rounded-md border border-line px-2.5 py-1 text-xs disabled:opacity-60"
            >
              {busy === "run" && <SpinnerIcon />}
              {t("gitlabBackup.runNow")}
            </button>
            <button
              type="button"
              onClick={() =>
                post({ action: state?.enabled ? "disable" : "enable" }, "save")
              }
              disabled={busy !== null}
              className="rounded-md border border-line px-2.5 py-1 text-xs disabled:opacity-60"
            >
              {state?.enabled ? t("gitlabBackup.disable") : t("gitlabBackup.enable")}
            </button>
            <button
              type="button"
              onClick={forget}
              disabled={busy !== null}
              className="rounded-md border border-line px-2.5 py-1 text-xs text-red-600 disabled:opacity-60 dark:text-red-400"
            >
              {t("gitlabBackup.forget")}
            </button>
          </div>
        </>
      ) : (
        <>
          <input
            type="url"
            value={projectUrl}
            onChange={(e) => setProjectUrl(e.target.value)}
            placeholder="https://gitlab.com/me/notes-backup"
            className={input}
            aria-label={t("gitlabBackup.projectUrl")}
          />
          <input
            // Write-only: it is sent once and never rendered back.
            type="password"
            value={token}
            onChange={(e) => setToken(e.target.value)}
            placeholder={t("gitlabBackup.token")}
            autoComplete="off"
            className={input}
            aria-label={t("gitlabBackup.token")}
          />
          <button
            type="button"
            onClick={async () => {
              await post({ action: "register", projectUrl, token }, "save");
              setToken("");
            }}
            disabled={busy !== null || !projectUrl || !token}
            className="flex items-center justify-center gap-1.5 self-start rounded-md bg-zinc-900 px-3 py-1.5 text-xs font-medium text-on-inverse disabled:opacity-60 dark:bg-zinc-100"
          >
            {busy === "save" && <SpinnerIcon />}
            {t("gitlabBackup.save")}
          </button>
        </>
      )}
      {problem && (
        <p className="text-xs text-red-600 dark:text-red-400">
          {t(`gitlabBackup.problem.${problem}` as never)}
        </p>
      )}
    </div>
  );
}
