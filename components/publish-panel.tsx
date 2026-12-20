"use client";

// Publishing the open note (#867): on or off for the note and for its folder,
// whether search engines may index the pages, and the public address. A page
// of the note options sheet (components/note-options-sheet.tsx).

import { useEffect, useState } from "react";

import { useT } from "@/components/i18n";
import { useToast } from "@/components/toast";
import { isCovered, publicHref, publicIndexHref } from "@/lib/publish/publish";
import {
  readPublishState,
  resyncPublished,
  setPublishIndexable,
  setPublishRule,
  subscribePublishState,
  type PublishState,
} from "@/lib/publish/publish-client";

function folderOf(path: string): string {
  const i = path.lastIndexOf("/");
  return i < 0 ? "" : path.slice(0, i);
}

/** Whether the open note has a public page, for the sheet's row. */
export function usePublished(owner: string, repo: string, path: string, active: boolean): boolean | null {
  const [state, setState] = useState<PublishState | null>(null);
  useEffect(() => {
    if (!active) return;
    let live = true;
    void readPublishState(owner, repo).then((s) => live && setState(s));
    const off = subscribePublishState(owner, repo, setState);
    return () => {
      live = false;
      off();
    };
  }, [owner, repo, active]);
  if (!state || !state.available) return null;
  return state.pages.includes(path);
}

function Switch({
  checked,
  disabled,
  onChange,
  label,
  description,
}: {
  checked: boolean;
  disabled?: boolean;
  onChange: (on: boolean) => void;
  label: string;
  description?: string;
}) {
  // Shown flipped at once; the saved state follows (or puts it back).
  const [shown, setShown] = useState(checked);
  const [prev, setPrev] = useState(checked);
  if (prev !== checked) {
    setPrev(checked);
    setShown(checked);
  }
  return (
    <label className="flex cursor-pointer items-center gap-3 border-b border-zinc-900/[0.05] px-3 py-3 last:border-b-0 dark:border-white/[0.06]">
      <span className="min-w-0 flex-1">
        <span className="block text-[15px] text-ink">{label}</span>
        {description && <span className="block text-xs text-ink-dim">{description}</span>}
      </span>
      <input
        type="checkbox"
        role="switch"
        checked={shown}
        disabled={disabled}
        onChange={(e) => {
          setShown(e.target.checked);
          onChange(e.target.checked);
        }}
        className="wsd-switch h-6 w-10 shrink-0 cursor-pointer appearance-none rounded-full bg-zinc-300 transition-colors before:block before:h-5 before:w-5 before:translate-x-0.5 before:rounded-full before:bg-white before:shadow before:transition-transform checked:bg-[var(--wsd-accent)] checked:before:translate-x-[18px] disabled:cursor-default disabled:opacity-50 dark:bg-zinc-600"
      />
    </label>
  );
}

export function PublishPanel({
  owner,
  repo,
  branch,
  path,
  dirty,
  onBack,
}: {
  owner: string;
  repo: string;
  branch: string;
  path: string;
  /** The note has changes not yet saved: the public page shows the saved text. */
  dirty: boolean;
  onBack: () => void;
}) {
  const t = useT();
  const toast = useToast();
  const [state, setState] = useState<PublishState | null>(null);
  const [busy, setBusy] = useState(false);
  // Bumped when a change fails, so every switch shows the saved state again.
  const [epoch, setEpoch] = useState(0);

  useEffect(() => {
    let live = true;
    void readPublishState(owner, repo, true).then((s) => live && setState(s));
    const off = subscribePublishState(owner, repo, setState);
    return () => {
      live = false;
      off();
    };
  }, [owner, repo]);

  const folder = folderOf(path);
  const config = state?.config ?? null;
  const notePublished = state?.pages.includes(path) ?? false;
  const noteRule = config?.notes.includes(path) ?? false;
  const folderRule = config ? config.folders.includes(folder) : false;
  const coveredByFolder = config ? isCovered({ ...config, notes: [] }, path) : false;
  const otherBranch = !!config?.branch && config.branch !== branch && (config.notes.length + config.folders.length > 0);
  const url = typeof window === "undefined" ? publicHref(owner, repo, path) : `${window.location.origin}${publicHref(owner, repo, path)}`;

  async function run(fn: () => Promise<{ skippedAssets?: string[] }>) {
    setBusy(true);
    try {
      const answer = await fn();
      if (answer.skippedAssets?.length) {
        toast?.toast("info", t("publish.skippedAssets", { n: answer.skippedAssets.length }));
      }
    } catch (e) {
      setEpoch((n) => n + 1);
      toast?.toast("error", e instanceof Error ? e.message : t("publish.failed"));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex shrink-0 items-center gap-2 px-3 pb-3">
        <button
          type="button"
          onClick={onBack}
          aria-label={t("settings.back")}
          className="rounded-full p-2 text-ink-label hover:bg-fill"
        >
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="m15 18-6-6 6-6" />
          </svg>
        </button>
        <h2 className="text-lg font-semibold text-ink-strong">{t("publish.title")}</h2>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-3 pb-8">
        {!state ? (
          <p className="px-3 text-sm text-ink-muted">{t("publish.loading")}</p>
        ) : !state.available ? (
          <p className="px-3 text-sm text-ink-muted">{t("publish.unavailable")}</p>
        ) : (
          <>
            <p className="mb-3 px-3 text-sm text-ink-muted">{t("publish.description")}</p>
            {otherBranch && (
              <p className="mb-3 rounded-xl bg-amber-50 px-3 py-2 text-[13px] text-amber-800 dark:bg-amber-950/40 dark:text-amber-300">
                {t("publish.otherBranch", { branch: config!.branch })}
              </p>
            )}
            <div key={epoch} className="mb-4 overflow-hidden rounded-2xl bg-zinc-900/[0.04] dark:bg-white/[0.05]">
              <Switch
                label={t("publish.note")}
                description={coveredByFolder ? t("publish.note.byFolder") : undefined}
                checked={noteRule || coveredByFolder}
                disabled={busy || (coveredByFolder && !noteRule)}
                onChange={(on) => run(() => setPublishRule(owner, repo, branch, "note", path, on))}
              />
              <Switch
                label={folder ? t("publish.folder", { folder }) : t("publish.root")}
                description={t("publish.folder.description")}
                checked={folderRule}
                disabled={busy}
                onChange={(on) => run(() => setPublishRule(owner, repo, branch, "folder", folder, on))}
              />
              <Switch
                label={t("publish.indexable")}
                description={t("publish.indexable.description")}
                checked={config?.indexable ?? false}
                disabled={busy}
                onChange={(on) => run(() => setPublishIndexable(owner, repo, branch, on))}
              />
            </div>

            {notePublished ? (
              <div className="mb-4 rounded-2xl bg-zinc-900/[0.04] p-3 dark:bg-white/[0.05]">
                <p className="mb-1 text-[11px] font-semibold uppercase tracking-wider text-ink-quiet">{t("publish.address")}</p>
                <p className="mb-2 break-all font-mono text-[13px] text-ink" data-testid="publish-url">
                  {url}
                </p>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      void navigator.clipboard?.writeText(url).then(
                        () => toast?.toast("success", t("publish.copied")),
                        () => toast?.toast("error", t("publish.failed")),
                      );
                    }}
                    className="rounded-lg border border-line-subtle px-3 py-1.5 text-sm hover:bg-fill"
                  >
                    {t("publish.copy")}
                  </button>
                  <a
                    href={publicHref(owner, repo, path)}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="rounded-lg border border-line-subtle px-3 py-1.5 text-sm hover:bg-fill"
                  >
                    {t("publish.open")}
                  </a>
                  <a
                    href={publicIndexHref(owner, repo)}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="rounded-lg border border-line-subtle px-3 py-1.5 text-sm hover:bg-fill"
                  >
                    {t("publish.openIndex")}
                  </a>
                </div>
                {dirty && <p className="mt-2 text-xs text-ink-dim">{t("publish.dirty")}</p>}
              </div>
            ) : (
              <p className="mb-4 px-3 text-sm text-ink-muted">{t("publish.notPublished")}</p>
            )}

            <div className="flex items-center justify-between gap-2 px-3 text-xs text-ink-dim">
              <span>{t("publish.count", { n: state.pages.length })}</span>
              <button
                type="button"
                disabled={busy || !config?.branch}
                onClick={() => run(() => resyncPublished(owner, repo, branch))}
                className="rounded-md px-2 py-1 hover:bg-fill disabled:opacity-50"
              >
                {busy ? t("publish.working") : t("publish.resync")}
              </button>
            </div>
            <p className="mt-3 px-3 text-xs text-ink-dim">
              <a href="/docs/publish" target="_blank" rel="noopener noreferrer" className="underline">
                {t("publish.docs")}
              </a>
            </p>
          </>
        )}
      </div>
    </div>
  );
}
