"use client";

// The browser half of `/import?url=<page>` (app/import/page.tsx): read which
// workspace this browser last had open and where it keeps imports, then
// replace this page with that workspace's import address — replace, so Back
// returns to the app that sent the person here rather than importing twice.
//
// Only a page sent from somewhere trusted goes straight through. Anyone can
// write an /import link — it names no repository — so a link in a message
// would otherwise commit a stranger's page to your workspace the moment you
// opened it. From anywhere else the page waits for one press of "取り込む".

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useSyncExternalStore } from "react";

import { storageKey } from "@/lib/branding";
import { importAddressHref } from "@/lib/workspace/import-address";
import {
  LAST_BACKEND_COOKIE,
  parseLastBackend,
  readLastWorkspace,
} from "@/lib/workspace/last-workspace";

/**
 * Sites whose /import links are followed without asking: this app itself and
 * the launcher's feed reader. Read from the referrer, which a link opened
 * with `rel="noopener"` (not `noreferrer`) still carries as an origin.
 */
const TRUSTED_SOURCES = ["https://launcher.ubikgear.com"];

function fromTrustedSource(): boolean {
  try {
    const from = new URL(document.referrer).origin;
    return from === window.location.origin || TRUSTED_SOURCES.includes(from);
  } catch {
    return false;
  }
}

/** Where to send the page: an address, or null for nowhere. */
function readTarget(url: string): string | null {
  const cookie = document.cookie
    .split("; ")
    .find((c) => c.startsWith(`${LAST_BACKEND_COOKIE}=`))
    ?.slice(LAST_BACKEND_COOKIE.length + 1);
  let folder = "";
  try {
    folder = localStorage.getItem(storageKey("importFolder")) ?? "";
  } catch {
    // Storage refused: the workspace root.
  }
  return importAddressHref({
    backend: parseLastBackend(cookie),
    workspace: readLastWorkspace(),
    folder,
    url,
  });
}

const noSubscribe = () => () => {};

export function ImportRedirect({ url }: { url: string | null }) {
  const router = useRouter();
  const target = useSyncExternalStore(
    noSubscribe,
    () => (url ? readTarget(url) : null),
    () => undefined,
  );

  const trusted = useSyncExternalStore(noSubscribe, fromTrustedSource, () => false);

  useEffect(() => {
    if (target && trusted) router.replace(target);
  }, [target, trusted, router]);

  const pending = target === undefined || (typeof target === "string" && trusted);
  const local = url ? importAddressHref({ backend: "local", workspace: null, folder: "", url }) : null;

  return (
    <main className="flex min-h-dvh flex-1 items-center justify-center p-6">
      <div
        className="w-full max-w-md rounded-xl border border-line bg-surface p-5 text-sm shadow-sm"
        data-testid="import-redirect"
        aria-busy={pending}
      >
        {!url ? (
          <>
            <h1 className="text-base font-semibold text-ink">取り込めませんでした</h1>
            <p role="alert" className="mt-2 text-ink-muted">
              取り込む記事のアドレスがありません。
            </p>
          </>
        ) : pending ? (
          <>
            <h1 className="text-base font-semibold text-ink">取り込み先を開いています…</h1>
            <p className="mt-2 break-all text-xs text-ink-muted">{url}</p>
          </>
        ) : target ? (
          <>
            <h1 className="text-base font-semibold text-ink">この記事を取り込みますか？</h1>
            <p className="mt-2 break-all text-xs text-ink-muted">{url}</p>
            <p className="mt-3 text-ink-muted">
              最後に開いたワークスペースにノートとして保存されます。心当たりのないリンクから開いた場合は取り込まないでください。
            </p>
            <div className="mt-4 flex flex-wrap justify-end gap-2">
              <Link href="/" className="rounded-md px-3 py-2 text-ink-detail hover:bg-fill">
                取り込まない
              </Link>
              <Link
                href={target}
                replace
                className="rounded-md bg-blue-600 px-3 py-2 font-medium text-white hover:bg-blue-700 dark:bg-blue-500 dark:hover:bg-blue-400"
              >
                取り込む
              </Link>
            </div>
          </>
        ) : (
          <>
            <h1 className="text-base font-semibold text-ink">取り込み先のワークスペースがありません</h1>
            <p className="mt-2 break-all text-xs text-ink-muted">{url}</p>
            <p className="mt-3 text-ink-muted">
              このブラウザでワークスペースを開いたことがありません。サインインしてワークスペースを開くか、このブラウザに取り込みます。
            </p>
            <div className="mt-4 flex flex-wrap justify-end gap-2">
              <Link href="/login" className="rounded-md px-3 py-2 text-ink-detail hover:bg-fill">
                GitHub でサインイン
              </Link>
              {local && (
                <Link
                  href={local}
                  replace
                  className="rounded-md bg-blue-600 px-3 py-2 font-medium text-white hover:bg-blue-700 dark:bg-blue-500 dark:hover:bg-blue-400"
                >
                  このブラウザに取り込む
                </Link>
              )}
            </div>
          </>
        )}
      </div>
    </main>
  );
}
