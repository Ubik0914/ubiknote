"use client";

// Kinds of note (#892): every `type` the workspace's notes have, and the notes
// of one kind as a table of the frontmatter they share (lib/workspace/note-types.ts).
// A new note of a kind starts from that kind's template, or with just its
// `type`, in the folder most notes of the kind are in.

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";

import { useHeaderSlot } from "@/components/header-slot-context";
import { useT } from "@/components/i18n";
import { useWorkspaceNotes } from "@/components/use-workspace-notes";
import { redirectToLoginExpired } from "@/lib/auth/callback-url";
import { storageKey } from "@/lib/branding";
import { apiReadFile } from "@/lib/workspace/file-api";
import { noteTypes, type NoteType } from "@/lib/workspace/note-types";
import { baseName } from "@/lib/workspace/path";
import type { TemplateChoice } from "@/lib/workspace/templates";
import { noteHref, workspaceRootHref } from "@/lib/workspace/workspace-ref";
import { SortIcon } from "@/components/ui-glyphs";

const SELECTED_KEY = storageKey("noteType");

function newNoteHref(owner: string, repo: string, type: NoteType): string {
  const q = new URLSearchParams();
  if (type.template) q.set("template", type.template);
  q.set("type", type.name);
  if (type.folder) q.set("folder", type.folder);
  return `${workspaceRootHref(owner, repo)}/new?${q.toString()}`;
}

export function TypesScreen({
  owner,
  repo,
  gitRef,
  templates,
}: {
  owner: string;
  repo: string;
  gitRef: string;
  /** The template folder's notes, read for their `type`. */
  templates: readonly TemplateChoice[];
}) {
  const t = useT();
  const router = useRouter();
  const slot = useHeaderSlot();
  const { notes } = useWorkspaceNotes(owner, repo, gitRef, redirectToLoginExpired);

  // The templates' text, for their `type`: the note list may leave the
  // config folder out, and there are only ever a handful of templates.
  const [templateTexts, setTemplateTexts] = useState<{ path: string; content: string }[]>([]);
  const templateKey = templates.map((x) => x.path).join("\n");
  useEffect(() => {
    let alive = true;
    const paths = templateKey ? templateKey.split("\n") : [];
    Promise.all(
      paths.map((path) =>
        apiReadFile(owner, repo, gitRef, path)
          .then((f) => ({ path, content: f.content }))
          .catch(() => null),
      ),
    ).then((list) => {
      if (alive) setTemplateTexts(list.filter((x): x is { path: string; content: string } => x !== null));
    });
    return () => {
      alive = false;
    };
  }, [owner, repo, gitRef, templateKey]);

  const types = useMemo(() => {
    if (notes === null) return null;
    const known = new Set(notes.map((n) => n.path));
    return noteTypes([...notes, ...templateTexts.filter((x) => !known.has(x.path))]);
  }, [notes, templateTexts]);

  const [selected, setSelected] = useState<string | null>(null);
  useEffect(() => {
    try {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- the last kind looked at, from this device's storage
      setSelected(localStorage.getItem(SELECTED_KEY));
    } catch {
      // No storage: start at the largest kind.
    }
  }, []);
  const current = types?.find((x) => x.name === selected) ?? types?.[0] ?? null;
  const pick = (name: string) => {
    setSelected(name);
    try {
      localStorage.setItem(SELECTED_KEY, name);
    } catch {
      // Not kept; the choice still holds on this page.
    }
  };

  const [sort, setSort] = useState<{ key: string; desc: boolean } | null>(null);
  const rows = useMemo(() => {
    if (!current) return [];
    const list = [...current.notes];
    if (sort) {
      const value = (n: (typeof list)[number]) =>
        sort.key === "" ? baseName(n.path) : (n.fields[sort.key] ?? "");
      list.sort((a, b) => {
        const x = value(a);
        const y = value(b);
        // Blank cells last, whichever way it runs.
        if (!x !== !y) return x ? -1 : 1;
        const c = x.localeCompare(y, undefined, { numeric: true });
        return sort.desc ? -c : c;
      });
    }
    return list;
  }, [current, sort]);

  // Browser tab title, as the graph sets its own.
  useEffect(() => {
    slot?.setTitle(t("types.title"));
    return () => slot?.setTitle(null);
    // `slot` is a fresh object each shell render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [t]);

  const header = (key: string, label: string) => (
    <th key={key || "name"} scope="col" className="whitespace-nowrap px-3 py-2 text-left font-medium">
      <button
        type="button"
        onClick={() => setSort((s) => (s && s.key === key ? { key, desc: !s.desc } : { key, desc: false }))}
        className="inline-flex items-center gap-1 hover:text-ink"
      >
        {label}
        {sort?.key === key && <SortIcon desc={sort.desc} />}
      </button>
    </th>
  );

  return (
    <main className="relative flex min-h-0 flex-1 flex-col overflow-hidden">
      <div className="min-h-0 flex-1 overflow-y-auto overscroll-y-contain px-3 pb-[calc(6rem+var(--wsd-safe-bottom))] pt-[var(--wsd-page-top)] sm:px-4 md:px-6 md:pt-[calc(var(--wsd-top-inset)+4.5rem)]">
        <div className="mx-auto w-full max-w-5xl" aria-busy={types === null || undefined}>
          <h1 className="text-xl font-semibold text-ink-strong">{t("types.title")}</h1>

          {types === null ? (
            <div className="mt-6 flex flex-col gap-2">
              {Array.from({ length: 5 }, (_, i) => (
                <div key={i} className="wsd-shimmer h-9 rounded-lg" />
              ))}
            </div>
          ) : types.length === 0 ? (
            <div className="mt-6 rounded-2xl border border-line-subtle p-5 text-sm text-ink-soft">
              <p>{t("types.empty")}</p>
              <pre className="mt-3 rounded-lg bg-fill-soft p-3 font-mono text-xs text-ink">{"---\ntype: 本\nauthor: …\n---"}</pre>
              <Link href="/docs/database-views#種類ごとの一覧" className="mt-3 inline-block text-[var(--wsd-accent)] hover:underline">
                {t("types.docs")}
              </Link>
            </div>
          ) : (
            <>
              <div role="tablist" aria-label={t("types.title")} className="mt-5 flex flex-wrap gap-1.5">
                {types.map((x) => (
                  <button
                    key={x.name}
                    type="button"
                    role="tab"
                    aria-selected={x.name === current?.name}
                    onClick={() => pick(x.name)}
                    className={`rounded-full border px-3 py-1.5 text-sm transition-colors ${
                      x.name === current?.name
                        ? "border-[color-mix(in_srgb,var(--wsd-accent)_60%,transparent)] bg-[color-mix(in_srgb,var(--wsd-accent)_14%,transparent)] text-ink"
                        : "border-line text-ink-muted hover:bg-fill-soft hover:text-ink-soft"
                    }`}
                  >
                    {x.name}
                    <span className="ml-1.5 tabular-nums text-ink-faint">{x.notes.length}</span>
                  </button>
                ))}
              </div>

              {current && (
                <section className="mt-5" aria-label={current.name}>
                  {/* No heading of its own: the selected chip above already
                      names the type. */}
                  <div className="mb-2 flex flex-wrap items-center gap-2">
                    <span className="text-xs text-ink-faint">
                      {current.template ? t("types.fromTemplate", { name: baseName(current.template) }) : null}
                    </span>
                    <button
                      type="button"
                      onClick={() => router.push(newNoteHref(owner, repo, current))}
                      className="ml-auto rounded-lg bg-[var(--wsd-accent)] px-3 py-1.5 text-sm font-semibold text-white shadow-sm hover:brightness-110 active:scale-95"
                    >
                      {t("types.new", { name: current.name })}
                    </button>
                  </div>
                  {current.notes.length === 0 ? (
                    <p className="rounded-xl border border-line-subtle p-4 text-sm text-ink-muted">{t("types.none")}</p>
                  ) : (
                    <div className="overflow-x-auto rounded-xl border border-line-subtle">
                      <table className="w-full min-w-[32rem] border-collapse text-sm">
                        <thead className="bg-fill-soft text-xs text-ink-muted">
                          <tr>
                            {header("", t("types.name"))}
                            {current.columns.map((c) => header(c, c))}
                          </tr>
                        </thead>
                        <tbody>
                          {rows.map((n) => (
                            <tr key={n.path} className="border-t border-line-subtle hover:bg-fill-soft">
                              {/* The name holds its width: squeezed by the other
                                  columns on a phone, a long title broke a
                                  character or two per line. Wider than the
                                  screen, the table scrolls sideways instead,
                                  and a very long name stops at two lines. */}
                              <td className="w-[45%] min-w-[13rem] px-3 py-2 sm:min-w-[16rem]">
                                <Link
                                  href={noteHref(owner, repo, n.path)}
                                  title={baseName(n.path)}
                                  className="line-clamp-2 font-medium text-ink hover:underline"
                                >
                                  {baseName(n.path)}
                                </Link>
                              </td>
                              {current.columns.map((c) => (
                                <td key={c} className="max-w-[16rem] truncate whitespace-nowrap px-3 py-2 text-ink-soft" title={n.fields[c] ?? ""}>
                                  {n.fields[c] ?? ""}
                                </td>
                              ))}
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </section>
              )}
            </>
          )}
        </div>
      </div>
    </main>
  );
}
