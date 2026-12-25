"use client";

// The page behind `/import?url=<page>` (app/import/page.tsx): "import this
// page into this workspace?", with the workspace changeable before anything is
// saved. It starts on the workspace this browser last had open; the list is
// the same one the switcher (⌘⇧M) shows — this browser's local workspace and
// each GitHub repository the app is installed on. Under the choice it says
// which folder the page will land in, the workspace's "取り込んだページの場所".
//
// Nothing is saved until OK. Anyone can write an /import link — it names no
// repository — so opening one must never commit a page by itself. OK replaces
// this page with the workspace's own import address, which runs the import;
// replaces, so Back returns to the app that sent the person here.

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";

import { storageKey } from "@/lib/branding";
import { importAddressHref } from "@/lib/workspace/import-address";
import {
  LAST_BACKEND_COOKIE,
  parseLastBackend,
  readLastWorkspace,
} from "@/lib/workspace/last-workspace";

type Repo = { owner: string; repo: string; private: boolean };

type Repos =
  | { status: "loading" }
  | { status: "ready"; repos: Repo[] }
  | { status: "signed-out" }
  | { status: "failed" };

/** Where a workspace puts imports, as far as this page knows. */
type Folder =
  | { status: "loading" }
  | { status: "ready"; folder: string; writable: boolean }
  | { status: "failed" };

const LOCAL = "local";
const keyOf = (owner: string, repo: string) => `github:${owner}/${repo}`;

/** The workspace this browser last had open, as a choice key; "" when none. */
function readRemembered(): string {
  const cookie = document.cookie
    .split("; ")
    .find((c) => c.startsWith(`${LAST_BACKEND_COOKIE}=`))
    ?.slice(LAST_BACKEND_COOKIE.length + 1);
  const backend = parseLastBackend(cookie);
  if (backend === "local") return LOCAL;
  const ws = readLastWorkspace();
  return ws ? keyOf(ws.owner, ws.repo) : "";
}

/** The import folder of the last-open workspace, kept in step by the shell. */
function readRememberedFolder(): string {
  try {
    return localStorage.getItem(storageKey("importFolder")) ?? "";
  } catch {
    return "";
  }
}

const noSubscribe = () => () => {};

export function ImportChooser({ url }: { url: string | null }) {
  const router = useRouter();
  const remembered = useSyncExternalStore(noSubscribe, readRemembered, () => "");
  const rememberedFolder = useSyncExternalStore(noSubscribe, readRememberedFolder, () => "");
  const [picked, setPicked] = useState<string | null>(null);
  const [repos, setRepos] = useState<Repos>({ status: "loading" });
  const [fetched, setFetched] = useState<Record<string, Folder>>({});

  // The GitHub side of the list. Signed out is an answer, not a failure: the
  // local workspace still works, and the page offers signing in.
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const res = await fetch("/api/github/repos");
        if (cancelled) return;
        if (res.status === 401) return setRepos({ status: "signed-out" });
        if (!res.ok) return setRepos({ status: "failed" });
        const data = (await res.json()) as {
          repos?: { name: string; private: boolean; connected?: boolean; owner: { login: string } }[];
        };
        if (cancelled) return;
        setRepos({
          status: "ready",
          // A repository the app is not installed on cannot be written to.
          repos: (data.repos ?? [])
            .filter((r) => r.connected !== false)
            .map((r) => ({ owner: r.owner.login, repo: r.name, private: r.private })),
        });
      } catch {
        if (!cancelled) setRepos({ status: "failed" });
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const githubKeys = repos.status === "ready" ? repos.repos.map((r) => keyOf(r.owner, r.repo)) : [];
  // The remembered workspace, once it is known to be on the list; else local.
  const fallback =
    remembered === LOCAL || (remembered && githubKeys.includes(remembered)) ? remembered : LOCAL;
  const selected = picked ?? (remembered && repos.status === "loading" ? remembered : fallback);
  const selectedRepo =
    selected === LOCAL || repos.status !== "ready"
      ? null
      : (repos.repos.find((r) => keyOf(r.owner, r.repo) === selected) ?? null);

  // The folder the selected workspace imports into. The remembered workspace's
  // is already in this browser; any other GitHub workspace's is read from its
  // settings the first time it is picked, and kept, so picking it again or
  // moving on before it answers loses nothing.
  const fetchKey = selectedRepo && selected !== remembered ? selected : null;
  const requested = useRef(new Set<string>());
  useEffect(() => {
    if (!fetchKey || !selectedRepo || requested.current.has(fetchKey)) return;
    requested.current.add(fetchKey);
    const { owner, repo } = selectedRepo;
    void (async () => {
      try {
        const q = new URLSearchParams({ owner, repo });
        const res = await fetch(`/api/github/workspace-settings?${q}`);
        if (!res.ok) throw new Error(String(res.status));
        const data = (await res.json()) as { importFolder?: string; writable?: boolean };
        setFetched((f) => ({
          ...f,
          [fetchKey]: {
            status: "ready",
            folder: data.importFolder ?? "",
            writable: data.writable !== false,
          },
        }));
      } catch {
        // Forgotten again, so picking it once more tries again.
        requested.current.delete(fetchKey);
        setFetched((f) => ({ ...f, [fetchKey]: { status: "failed" } }));
      }
    })();
  }, [fetchKey, selectedRepo]);

  const folder: Folder =
    selected === remembered
      ? { status: "ready", folder: rememberedFolder, writable: true }
      : selected === LOCAL
        ? { status: "ready", folder: "", writable: true }
        : (fetched[selected] ?? { status: "loading" });

  const target =
    url && folder.status === "ready" && folder.writable
      ? importAddressHref({
          backend: selected === LOCAL ? "local" : "github",
          workspace: selectedRepo,
          folder: folder.folder,
          url,
        })
      : null;

  if (!url) {
    return (
      <Shell>
        <h1 className="text-base font-semibold text-ink">取り込めませんでした</h1>
        <p role="alert" className="mt-2 text-ink-muted">
          取り込む記事のアドレスがありません。
        </p>
      </Shell>
    );
  }

  return (
    <Shell>
      <h1 className="text-base font-semibold text-ink">このワークスペースに取り込みますか？</h1>
      <p className="mt-2 break-all text-xs text-ink-muted">{url}</p>

      <fieldset className="mt-4">
        <legend className="text-xs font-medium text-ink-muted">取り込み先</legend>
        <div className="mt-1.5 max-h-64 overflow-y-auto rounded-lg border border-line" role="radiogroup">
          <Choice
            checked={selected === LOCAL}
            onSelect={() => setPicked(LOCAL)}
            label="このブラウザ"
            detail="ローカルワークスペース"
          />
          {repos.status === "ready" &&
            repos.repos.map((r) => {
              const key = keyOf(r.owner, r.repo);
              return (
                <Choice
                  key={key}
                  checked={selected === key}
                  onSelect={() => setPicked(key)}
                  label={r.repo}
                  detail={r.owner}
                />
              );
            })}
          {repos.status === "loading" && (
            <p className="px-3 py-2.5 text-xs text-ink-muted">GitHub のワークスペースを読み込み中…</p>
          )}
          {repos.status === "failed" && (
            <p className="px-3 py-2.5 text-xs text-ink-muted">GitHub のワークスペースを読み込めませんでした。</p>
          )}
          {repos.status === "signed-out" && (
            <p className="px-3 py-2.5 text-xs text-ink-muted">
              GitHub のワークスペースに取り込むには{" "}
              <Link href="/login" className="text-ink underline underline-offset-2">
                サインイン
              </Link>
              してください。
            </p>
          )}
        </div>
      </fieldset>

      <p className="mt-3 text-xs text-ink-muted" aria-live="polite">
        {folder.status === "loading"
          ? "保存先を確認中…"
          : folder.status === "failed"
            ? "このワークスペースの設定を読み込めませんでした。"
            : !folder.writable
              ? "このワークスペースには書き込めません。別のワークスペースを選択してください。"
              : `保存先: ${folder.folder ? `${folder.folder}/` : "ワークスペース直下"}`}
      </p>

      <div className="mt-4 flex flex-wrap justify-end gap-2">
        <Link href="/" className="rounded-md px-3 py-2 text-ink-detail hover:bg-fill">
          キャンセル
        </Link>
        <button
          type="button"
          disabled={!target}
          onClick={() => target && router.replace(target)}
          className="rounded-md bg-blue-600 px-4 py-2 font-medium text-white hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-50 dark:bg-blue-500 dark:hover:bg-blue-400"
        >
          OK
        </button>
      </div>
    </Shell>
  );
}

function Shell({ children }: { children: React.ReactNode }) {
  return (
    <main className="flex min-h-dvh flex-1 items-center justify-center p-6">
      <div
        className="w-full max-w-md rounded-xl border border-line bg-surface p-5 text-sm shadow-sm"
        data-testid="import-chooser"
      >
        {children}
      </div>
    </main>
  );
}

function Choice({
  checked,
  onSelect,
  label,
  detail,
}: {
  checked: boolean;
  onSelect: () => void;
  label: string;
  detail: string;
}) {
  return (
    <button
      type="button"
      role="radio"
      aria-checked={checked}
      onClick={onSelect}
      className={`flex w-full items-center gap-3 border-b border-line px-3 py-2.5 text-left last:border-b-0 ${
        checked ? "bg-fill" : "hover:bg-fill/60"
      }`}
    >
      <span
        aria-hidden
        className={`flex h-4 w-4 shrink-0 items-center justify-center rounded-full border ${
          checked ? "border-blue-600 dark:border-blue-400" : "border-line-strong"
        }`}
      >
        {checked && <span className="h-2 w-2 rounded-full bg-blue-600 dark:bg-blue-400" />}
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-ink">{label}</span>
        <span className="block truncate text-xs text-ink-muted">{detail}</span>
      </span>
    </button>
  );
}
