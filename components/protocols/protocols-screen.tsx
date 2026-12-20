"use client";

// Workspace Protocol: the rules this workspace runs by, in one place. One
// screen in three states, all in the URL so a link, Back and a reload land
// where they were:
//
//   /protocols              the overview and the list
//   /protocols?id=<id>      one protocol: its text, settings and history
//   /protocols?id=<id>&edit=1, /protocols?new=1   the editor
//
// The data goes through the workspace's backend (backend.protocols), which is
// lib/protocols/service.ts either way — the same functions the MCP tools
// call — so what is shown here is what a connected AI client reads.

import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useMemo, useState } from "react";

import { useHeaderSlot } from "@/components/header-slot-context";
import { useLocale, useT } from "@/components/i18n";
import { MarkdownView } from "@/components/markdown-view";
import { ProtocolEditor, changesOf, inputOf, type EditorValues } from "@/components/protocols/protocol-editor";
import {
  formatDate,
  issueText,
  scopeLabel,
  StatusPill,
  TypeChip,
  typeLabel,
} from "@/components/protocols/protocol-bits";
import { useToast } from "@/components/toast";
import { useWorkspaceNotes } from "@/components/use-workspace-notes";
import { redirectToLoginExpired } from "@/lib/auth/callback-url";
import type { MessageKey } from "@/lib/i18n/messages";
import type { ProtocolList } from "@/lib/protocols/client";
import { BUILTIN_PROTOCOL_TYPES, PROTOCOL_STATUSES, type Protocol, type ProtocolStatus } from "@/lib/protocols/model";
import { filterProtocols, ProtocolError, type HistoryEntry } from "@/lib/protocols/service";
import { backendFor } from "@/lib/workspace/backend";
import { dirName } from "@/lib/workspace/path";

/** Files a workspace may already keep its rules in, offered for import when there are no protocols. */
const RULE_FILES = ["CLAUDE.md", "AGENTS.md"] as const;

type Load = { status: "loading" } | { status: "failed" } | { status: "ready"; data: ProtocolList };

export function ProtocolsScreen({
  owner,
  repo,
  gitRef,
  readOnly,
}: {
  owner: string;
  repo: string;
  gitRef: string;
  readOnly: boolean;
}) {
  const t = useT();
  const locale = useLocale();
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const slot = useHeaderSlot();
  const toastCtx = useToast();
  const client = useMemo(() => backendFor(owner, repo).protocols({ owner, repo, branch: gitRef }), [owner, repo, gitRef]);

  const [load, setLoad] = useState<Load>({ status: "loading" });
  const reload = useCallback(() => {
    let alive = true;
    client.list().then(
      (data) => alive && setLoad({ status: "ready", data }),
      () => alive && setLoad({ status: "failed" }),
    );
    return () => {
      alive = false;
    };
  }, [client]);
  useEffect(() => reload(), [reload]);

  useEffect(() => {
    slot?.setTitle(t("protocols.title"));
    return () => slot?.setTitle(null);
    // `slot` is a fresh object each shell render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [t]);

  const id = params.get("id");
  const editing = params.get("edit") === "1" || params.get("new") === "1";
  const creating = params.get("new") === "1";
  const go = (q: Record<string, string> | null) =>
    router.push(q ? `${pathname}?${new URLSearchParams(q).toString()}` : pathname);

  const protocols = load.status === "ready" ? load.data.protocols : [];
  const current = id ? protocols.find((p) => p.id === id) ?? null : null;

  // Folders for the scope field: where the workspace's notes are.
  const { notes } = useWorkspaceNotes(owner, repo, gitRef, redirectToLoginExpired, { refreshOnFocus: false, active: editing });
  const folders = useMemo(() => {
    const set = new Set<string>();
    for (const n of notes ?? []) {
      for (let d = dirName(n.path); d; d = dirName(d)) set.add(d);
    }
    return [...set].filter((d) => !d.startsWith(".")).sort();
  }, [notes]);

  // ── Saving ──
  const [saving, setSaving] = useState(false);
  // A failure belongs to the view it happened in; moving to another drops it.
  const viewKey = `${id ?? ""}:${editing}`;
  const [failure, setFailure] = useState<{ view: string; node: React.ReactNode } | null>(null);
  const saveError = failure?.view === viewKey ? failure.node : null;
  const setSaveError = (node: React.ReactNode) => setFailure(node ? { view: viewKey, node } : null);

  const describeError = (e: unknown): React.ReactNode => {
    if (e instanceof ProtocolError) {
      if (e.code === "stale") {
        return (
          <span>
            {t("protocols.error.stale")}{" "}
            <button type="button" onClick={() => reload()} className="font-semibold underline">
              {t("protocols.reload")}
            </button>
          </span>
        );
      }
      if (e.code === "limit") return t("protocols.error.limit");
      if (e.code === "not-found") return t("protocols.error.notFound");
      if (e.code === "invalid" && e.fields.length > 0) return t("protocols.error.generic", { message: e.fields.map((f) => f.field).join(", ") });
      return t("protocols.error.generic", { message: e.message });
    }
    return t("protocols.error.generic", { message: e instanceof Error ? e.message : String(e) });
  };

  const applyChange = (protocol: Protocol | null, removedId: string | null, metadata: ProtocolList["metadata"]) => {
    setLoad((l) => {
      if (l.status !== "ready") return l;
      let list = l.data.protocols.filter((p) => p.id !== (protocol?.id ?? removedId));
      if (protocol) list = [...list, protocol];
      return { status: "ready", data: { protocols: filterProtocols(list), metadata } };
    });
  };

  const save = async (values: EditorValues) => {
    setSaving(true);
    setSaveError(null);
    try {
      const res = current && !creating
        ? await client.update(current.id, changesOf(current, values), current.version)
        : await client.create(inputOf(values));
      applyChange(res.protocol, null, res.metadata);
      toastCtx?.toast("success", t("protocols.saved", { name: res.protocol.name }));
      router.replace(`${pathname}?${new URLSearchParams({ id: res.protocol.id }).toString()}`);
    } catch (e) {
      setSaveError(describeError(e));
    } finally {
      setSaving(false);
    }
  };

  const setStatus = async (p: Protocol, status: ProtocolStatus) => {
    try {
      const res = await client.update(p.id, { status }, p.version);
      applyChange(res.protocol, null, res.metadata);
      toastCtx?.toast("success", t("protocols.saved", { name: res.protocol.name }));
    } catch (e) {
      toastCtx?.toast("error", e instanceof ProtocolError && e.code === "stale" ? t("protocols.error.stale") : t("protocols.error.generic", { message: e instanceof Error ? e.message : String(e) }));
      if (e instanceof ProtocolError && e.code === "stale") reload();
    }
  };

  const remove = async (p: Protocol) => {
    const ask = client.keepsHistory ? "protocols.deleteConfirmHistory" : "protocols.deleteConfirm";
    if (!window.confirm(t(ask, { name: p.name }))) return;
    try {
      const res = await client.remove(p.id, p.version);
      applyChange(null, p.id, res.metadata);
      toastCtx?.toast("success", t("protocols.deleted", { name: p.name }));
      go(null);
    } catch (e) {
      toastCtx?.toast("error", e instanceof ProtocolError && e.code === "stale" ? t("protocols.error.stale") : t("protocols.error.generic", { message: e instanceof Error ? e.message : String(e) }));
      if (e instanceof ProtocolError && e.code === "stale") reload();
    }
  };

  // ── Import a rules file as the first protocol ──
  const [importable, setImportable] = useState<{ path: string; content: string } | null>(null);
  const empty = load.status === "ready" && load.data.protocols.length === 0;
  useEffect(() => {
    if (!empty || readOnly) return;
    let alive = true;
    (async () => {
      for (const path of RULE_FILES) {
        try {
          const file = await backendFor(owner, repo).readFile({ owner, repo, branch: gitRef }, path);
          if (file.content.trim()) {
            if (alive) setImportable({ path, content: file.content });
            return;
          }
        } catch {
          // Not there: try the next.
        }
      }
    })();
    return () => {
      alive = false;
    };
  }, [empty, readOnly, owner, repo, gitRef]);
  const importRules = async () => {
    if (!importable) return;
    setSaving(true);
    try {
      const res = await client.create({
        name: importable.path,
        type: "core",
        description: "",
        scope: "/",
        priority: 50,
        status: "active",
        content: importable.content,
      });
      applyChange(res.protocol, null, res.metadata);
      toastCtx?.toast("success", t("protocols.saved", { name: res.protocol.name }));
    } catch (e) {
      toastCtx?.toast("error", e instanceof ProtocolError && e.code === "invalid" ? t("protocols.error.content") : String(e instanceof Error ? e.message : e));
    } finally {
      setSaving(false);
    }
  };

  return (
    <main className="relative flex min-h-0 flex-1 flex-col overflow-hidden">
      <div className="min-h-0 flex-1 overflow-y-auto overscroll-y-contain px-3 pb-[calc(6rem+var(--wsd-safe-bottom))] pt-[var(--wsd-page-top)] sm:px-4 md:px-6 md:pt-[calc(var(--wsd-top-inset)+4.5rem)]">
        <div className="mx-auto w-full max-w-5xl" aria-busy={load.status === "loading" || undefined}>
          {load.status === "loading" ? (
            <>
              <h1 className="text-xl font-semibold text-ink-strong">{t("protocols.title")}</h1>
              <div className="mt-6 flex flex-col gap-2">
                {Array.from({ length: 4 }, (_, i) => (
                  <div key={i} className="wsd-shimmer h-14 rounded-xl" />
                ))}
              </div>
            </>
          ) : load.status === "failed" ? (
            <>
              <h1 className="text-xl font-semibold text-ink-strong">{t("protocols.title")}</h1>
              <div role="alert" className="mt-6 rounded-xl border border-line-subtle p-4 text-sm text-ink-soft">
                {t("protocols.loadFailed")}{" "}
                <button type="button" onClick={() => { setLoad({ status: "loading" }); reload(); }} className="font-semibold text-[var(--wsd-accent)] hover:underline">
                  {t("protocols.retry")}
                </button>
              </div>
            </>
          ) : editing && !readOnly ? (
            <>
              <BackLink onClick={() => (current && !creating ? go({ id: current.id }) : go(null))} label={current && !creating ? current.name : t("protocols.back")} />
              <h1 className="mt-2 text-xl font-semibold text-ink-strong">
                {creating ? t("protocols.new") : current ? t("protocols.edit") : t("protocols.error.notFound")}
              </h1>
              {(creating || current) && (
                <ProtocolEditor
                  key={creating ? "new" : `${current?.id}:${current?.version}`}
                  initial={creating ? null : current}
                  others={protocols}
                  folders={folders}
                  saving={saving}
                  error={saveError}
                  onSave={save}
                  onCancel={(dirty) => {
                    if (dirty && !window.confirm(t("protocols.discard"))) return;
                    if (current && !creating) go({ id: current.id });
                    else go(null);
                  }}
                />
              )}
            </>
          ) : id ? (
            current ? (
              <ProtocolDetail
                protocol={current}
                client={client}
                readOnly={readOnly}
                locale={locale}
                onBack={() => go(null)}
                onEdit={() => go({ id: current.id, edit: "1" })}
                onStatus={(s) => setStatus(current, s)}
                onDelete={() => remove(current)}
              />
            ) : (
              <>
                <BackLink onClick={() => go(null)} label={t("protocols.back")} />
                <p className="mt-6 text-sm text-ink-muted">{t("protocols.error.notFound")}</p>
              </>
            )
          ) : (
            <ProtocolOverview
              data={load.data}
              readOnly={readOnly}
              locale={locale}
              importable={importable?.path ?? null}
              busy={saving}
              onImport={importRules}
              onNew={() => go({ new: "1" })}
              onOpen={(p) => go({ id: p.id })}
            />
          )}
        </div>
      </div>
    </main>
  );
}

function BackLink({ onClick, label }: { onClick: () => void; label: string }) {
  return (
    <button type="button" onClick={onClick} className="inline-flex items-center gap-1 text-sm text-ink-muted hover:text-ink">
      <span aria-hidden="true">←</span>
      <span className="max-w-[20rem] truncate">{label}</span>
    </button>
  );
}

// ── The overview and the list ────────────────────────────────────────────────

const STATE_CLASS = {
  ok: "border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300",
  warning: "border-amber-500/40 bg-amber-500/10 text-amber-800 dark:text-amber-200",
  error: "border-red-500/40 bg-red-500/10 text-red-700 dark:text-red-300",
  empty: "border-line text-ink-muted",
} as const;

function ProtocolOverview({
  data,
  readOnly,
  locale,
  importable,
  busy,
  onImport,
  onNew,
  onOpen,
}: {
  data: ProtocolList;
  readOnly: boolean;
  locale: string;
  importable: string | null;
  busy: boolean;
  onImport: () => void;
  onNew: () => void;
  onOpen: (p: Protocol) => void;
}) {
  const t = useT();
  const { protocols, metadata } = data;
  const [type, setType] = useState<string>("");
  const [status, setStatus] = useState<string>("");
  const [query, setQuery] = useState("");
  const byId = useMemo(() => new Map(protocols.map((p) => [p.id, p])), [protocols]);
  const types = useMemo(() => {
    const present = new Set(protocols.map((p) => p.type));
    return [...BUILTIN_PROTOCOL_TYPES.filter((x) => present.has(x)), ...[...present].filter((x) => !(BUILTIN_PROTOCOL_TYPES as readonly string[]).includes(x)).sort()];
  }, [protocols]);
  const shown = useMemo(
    () => filterProtocols(protocols, { type: type || undefined, status: status || undefined, query }),
    [protocols, type, status, query],
  );
  const flagged = useMemo(() => new Set(metadata.issues.flatMap((i) => i.ids)), [metadata.issues]);

  const chip = (active: boolean) =>
    `rounded-full border px-3 py-1 text-sm transition-colors ${
      active
        ? "border-[color-mix(in_srgb,var(--wsd-accent)_60%,transparent)] bg-[color-mix(in_srgb,var(--wsd-accent)_14%,transparent)] text-ink"
        : "border-line text-ink-muted hover:bg-fill-soft hover:text-ink-soft"
    }`;

  return (
    <>
      <div className="flex flex-wrap items-start gap-3">
        <div className="min-w-0 flex-1">
          <h1 className="text-xl font-semibold text-ink-strong">{t("protocols.title")}</h1>
          <p className="mt-1 max-w-2xl text-sm text-ink-muted">{t("protocols.lead")}</p>
        </div>
        {!readOnly && (
          <button
            type="button"
            onClick={onNew}
            className="rounded-lg bg-[var(--wsd-accent)] px-3 py-1.5 text-sm font-semibold text-white shadow-sm hover:brightness-110 active:scale-95"
          >
            {t("protocols.new")}
          </button>
        )}
      </div>

      {/* The whole workspace's state, in one line: is it consistent, how many
          rules apply, when it last changed, and the version a client sees. */}
      <section aria-label={t("protocols.title")} className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-2 rounded-xl border border-line-subtle px-4 py-3 text-sm">
        <span className={`rounded-full border px-2.5 py-0.5 text-xs font-medium ${STATE_CLASS[metadata.status]}`}>
          {t(`protocols.status.${metadata.status}` as MessageKey)}
        </span>
        <span className="text-ink">{t("protocols.overview.active", { n: metadata.counts.active })}</span>
        <span className="text-ink-muted">{t("protocols.overview.total", { n: metadata.counts.total })}</span>
        {Object.entries(metadata.counts.byType).length > 0 && (
          <span className="flex flex-wrap gap-1.5">
            {Object.entries(metadata.counts.byType)
              .sort((a, b) => b[1] - a[1])
              .map(([k, n]) => (
                <span key={k} className="rounded-md bg-fill-soft px-1.5 py-0.5 text-xs text-ink-soft">
                  {typeLabel(t, k)} <span className="tabular-nums text-ink-faint">{n}</span>
                </span>
              ))}
          </span>
        )}
        <span className="ml-auto flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-ink-faint">
          {metadata.updated_at && <span>{t("protocols.overview.updated", { date: formatDate(metadata.updated_at, locale) })}</span>}
          <span className="font-mono" title={t("protocols.overview.hashTitle", { hash: metadata.content_hash })}>
            {t("protocols.overview.version", { v: metadata.protocol_version })}
          </span>
        </span>
      </section>

      {metadata.issues.length > 0 && (
        <section className="mt-3 rounded-xl border border-amber-500/30 bg-amber-500/5 px-4 py-3">
          <h2 className="text-sm font-semibold text-ink">{t("protocols.issues.title")}</h2>
          <ul className="mt-1.5 flex list-disc flex-col gap-1 pl-5 text-sm text-ink-soft">
            {metadata.issues.map((issue, i) => (
              <li key={i} className={issue.level === "error" ? "text-red-700 dark:text-red-300" : undefined}>
                {issueText(t, issue, byId)}
              </li>
            ))}
          </ul>
        </section>
      )}

      {protocols.length === 0 ? (
        <div className="mt-6 rounded-2xl border border-line-subtle p-5 text-sm text-ink-soft">
          <p>{t("protocols.empty")}</p>
          <div className="mt-4 flex flex-wrap items-center gap-2">
            {!readOnly && (
              <button type="button" onClick={onNew} className="rounded-lg border border-line px-3 py-1.5 font-medium text-ink hover:bg-fill-soft">
                {t("protocols.new")}
              </button>
            )}
            {!readOnly && importable && (
              <button
                type="button"
                onClick={onImport}
                disabled={busy}
                title={t("protocols.importHint", { name: importable })}
                className="rounded-lg border border-line px-3 py-1.5 font-medium text-ink hover:bg-fill-soft disabled:opacity-60"
              >
                {t("protocols.import", { name: importable })}
              </button>
            )}
            <Link href="/docs/workspace-protocol" className="text-[var(--wsd-accent)] hover:underline">
              /docs/workspace-protocol
            </Link>
          </div>
          {!readOnly && importable && <p className="mt-2 text-xs text-ink-faint">{t("protocols.importHint", { name: importable })}</p>}
        </div>
      ) : (
        <>
          <div className="mt-5 flex flex-col gap-3">
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={t("protocols.search")}
              aria-label={t("protocols.search")}
              className="w-full rounded-lg border border-line bg-transparent px-3 py-2 text-sm text-ink outline-none focus:border-[var(--wsd-accent)] sm:max-w-sm"
            />
            <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label={t("protocols.filter.type")}>
              <button type="button" aria-pressed={type === ""} onClick={() => setType("")} className={chip(type === "")}>
                {t("protocols.filter.all")}
              </button>
              {types.map((x) => (
                <button key={x} type="button" aria-pressed={type === x} onClick={() => setType(type === x ? "" : x)} className={chip(type === x)}>
                  {typeLabel(t, x)}
                </button>
              ))}
            </div>
            <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label={t("protocols.filter.status")}>
              <button type="button" aria-pressed={status === ""} onClick={() => setStatus("")} className={chip(status === "")}>
                {t("protocols.filter.all")}
              </button>
              {PROTOCOL_STATUSES.map((s) => (
                <button key={s} type="button" aria-pressed={status === s} onClick={() => setStatus(status === s ? "" : s)} className={chip(status === s)}>
                  {t(`protocols.status.${s}` as MessageKey)} <span className="tabular-nums text-ink-faint">{metadata.counts[s]}</span>
                </button>
              ))}
            </div>
          </div>

          {shown.length === 0 ? (
            <p className="mt-4 rounded-xl border border-line-subtle p-4 text-sm text-ink-muted">{t("protocols.noMatch")}</p>
          ) : (
            <ul className="mt-4 flex flex-col divide-y divide-line-subtle overflow-hidden rounded-xl border border-line-subtle">
              {shown.map((p) => (
                <li key={p.id}>
                  <button
                    type="button"
                    onClick={() => onOpen(p)}
                    className={`flex w-full flex-col gap-1 px-4 py-3 text-left hover:bg-fill-soft ${p.status === "archived" ? "opacity-70" : ""}`}
                  >
                    <span className="flex w-full items-center gap-2">
                      {flagged.has(p.id) && <span aria-hidden="true" className="h-2 w-2 shrink-0 rounded-full bg-amber-500" />}
                      <span className="min-w-0 truncate font-medium text-ink">{p.name}</span>
                      <TypeChip t={t} type={p.type} />
                      <span className="ml-auto flex shrink-0 items-center gap-2">
                        <StatusPill t={t} status={p.status} />
                      </span>
                    </span>
                    {p.description && <span className="line-clamp-1 text-sm text-ink-muted">{p.description}</span>}
                    <span className="flex flex-wrap gap-x-3 gap-y-0.5 text-xs text-ink-faint">
                      <span>{scopeLabel(t, p.scope)}</span>
                      <span className="tabular-nums">
                        {t("protocols.field.priority")} {p.priority}
                      </span>
                      <span className="tabular-nums">{t("protocols.version", { n: p.version })}</span>
                      <span>{formatDate(p.updated_at, locale)}</span>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </>
  );
}

// ── One protocol ─────────────────────────────────────────────────────────────

function ProtocolDetail({
  protocol: p,
  client,
  readOnly,
  locale,
  onBack,
  onEdit,
  onStatus,
  onDelete,
}: {
  protocol: Protocol;
  client: { keepsHistory: boolean; get: (id: string) => Promise<{ history: HistoryEntry[] | null }> };
  readOnly: boolean;
  locale: string;
  onBack: () => void;
  onEdit: () => void;
  onStatus: (s: ProtocolStatus) => void;
  onDelete: () => void;
}) {
  const t = useT();
  const [history, setHistory] = useState<HistoryEntry[] | null | "loading">("loading");
  useEffect(() => {
    if (!client.keepsHistory) return;
    let alive = true;
    client.get(p.id).then(
      (r) => alive && setHistory(r.history),
      () => alive && setHistory(null),
    );
    return () => {
      alive = false;
    };
  }, [client, p.id, p.version]);

  const row = (k: string, v: React.ReactNode) => (
    <div className="flex gap-3 py-1.5">
      <dt className="w-20 shrink-0 text-ink-faint">{k}</dt>
      <dd className="min-w-0 text-ink">{v}</dd>
    </div>
  );

  return (
    <>
      <BackLink onClick={onBack} label={t("protocols.back")} />
      <div className="mt-2 flex flex-wrap items-start gap-3">
        <div className="min-w-0 flex-1">
          <h1 className="text-xl font-semibold text-ink-strong">{p.name}</h1>
          {p.description && <p className="mt-1 text-sm text-ink-muted">{p.description}</p>}
        </div>
        {!readOnly && (
          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={onEdit} className="rounded-lg bg-[var(--wsd-accent)] px-3 py-1.5 text-sm font-semibold text-white shadow-sm hover:brightness-110">
              {t("protocols.edit")}
            </button>
            {p.status === "archived" || p.status === "draft" ? (
              <button type="button" onClick={() => onStatus("active")} className="rounded-lg border border-line px-3 py-1.5 text-sm text-ink hover:bg-fill-soft">
                {t("protocols.activate")}
              </button>
            ) : (
              <button type="button" onClick={() => onStatus("archived")} className="rounded-lg border border-line px-3 py-1.5 text-sm text-ink hover:bg-fill-soft">
                {t("protocols.archive")}
              </button>
            )}
            <button type="button" onClick={onDelete} className="rounded-lg border border-red-500/40 px-3 py-1.5 text-sm text-red-700 hover:bg-red-500/10 dark:text-red-300">
              {t("protocols.delete")}
            </button>
          </div>
        )}
      </div>

      <div className="mt-5 grid gap-6 md:grid-cols-[minmax(0,1fr)_17rem]">
        <article className="min-w-0 rounded-xl border border-line-subtle px-5 py-4">
          {p.content.trim() ? <MarkdownView content={p.content} /> : <p className="text-sm text-ink-faint">{t("protocols.previewEmpty")}</p>}
        </article>
        <aside className="flex flex-col gap-5 text-sm">
          <dl className="divide-y divide-line-subtle">
            {row(t("protocols.field.type"), <TypeChip t={t} type={p.type} />)}
            {row(t("protocols.field.scope"), <span className={p.scope === "/" ? undefined : "font-mono text-[13px]"}>{scopeLabel(t, p.scope)}</span>)}
            {row(t("protocols.field.priority"), <span className="tabular-nums">{p.priority}</span>)}
            {row(t("protocols.field.status"), <StatusPill t={t} status={p.status} />)}
            {row(t("protocols.field.version"), <span className="tabular-nums">{p.version}</span>)}
            {row(t("protocols.field.created"), formatDate(p.created_at, locale))}
            {row(t("protocols.field.updated"), formatDate(p.updated_at, locale))}
            {row(t("protocols.field.mcp"), p.status === "active" ? t("protocols.mcp.sent") : t("protocols.mcp.notSent"))}
          </dl>
          <section>
            <h2 className="text-xs font-semibold text-ink-muted">{t("protocols.history")}</h2>
            {!client.keepsHistory ? (
              <p className="mt-1.5 text-xs text-ink-faint">{t("protocols.historyNone")}</p>
            ) : history === "loading" ? (
              <div className="mt-2 flex flex-col gap-1.5">
                <div className="wsd-shimmer h-8 rounded-md" />
                <div className="wsd-shimmer h-8 rounded-md" />
              </div>
            ) : !history || history.length === 0 ? (
              <p className="mt-1.5 text-xs text-ink-faint">{t("protocols.historyEmpty")}</p>
            ) : (
              <ol className="mt-1.5 flex flex-col gap-2">
                {history.map((h) => (
                  <li key={h.sha} className="text-xs">
                    <span className="block text-ink">{h.message.split("\n")[0]}</span>
                    <span className="text-ink-faint">
                      {h.author ?? ""} · {formatDate(h.date, locale)} · <span className="font-mono">{h.sha.slice(0, 7)}</span>
                    </span>
                  </li>
                ))}
              </ol>
            )}
          </section>
        </aside>
      </div>
    </>
  );
}
