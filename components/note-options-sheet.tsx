"use client";

import { useState, type CSSProperties, type ReactNode } from "react";

import { BottomSheet } from "@/components/bottom-sheet";
import { useT } from "@/components/i18n";
import { NoteHistory } from "@/components/note-history";
import { PublishPanel, usePublished } from "@/components/publish-panel";
import { CommentThreads } from "@/components/comment-threads";
import { useLocale } from "@/components/i18n";
import { useComments } from "@/lib/comments/comment-store";
import { DownloadIcon, PrinterIcon } from "@/components/note-view-icons";
import { PinIcon } from "@/components/home/home-parts";
import { CopyIcon, LinkIcon } from "@/components/workspace-icons";
import { isPinned, togglePin } from "@/lib/workspace/home-store";
import type { ToolbarItem } from "@/components/toolbar-items-context";
import type { HistoryLayout } from "@/lib/workspace/settings-types";

type Row = {
  key: string;
  icon: ReactNode;
  label: string;
  description?: string;
  onSelect: () => void;
  chevron?: boolean;
  href?: string;
};

/**
 * Everything that can be done to the open note, behind the "⋯" at the end of
 * its toolbar: its version history, export, copying a reference to it, opening
 * it on GitHub, and any toolbar button the row had no room for.
 *
 * A full-screen bottom sheet (components/bottom-sheet.tsx) with two pages —
 * the list, and the version history — that slide sideways into each other:
 * the history comes in from the right, the list steps back behind it, and
 * Back reverses it.
 */
export function NoteOptionsSheet({
  open,
  onClose,
  name,
  path,
  owner,
  repo,
  branch,
  hasHistory,
  githubUrl,
  folded,
  navigate = [],
  historyLayout,
  onHistoryLayoutChange,
  onExportMarkdown,
  onExportPdf,
  onCopy,
  onRestore,
  currentText,
  onRestorePart,
  canPublish = false,
  dirty = false,
  commentAuthor = null,
  canComment = false,
}: {
  /** Who comments are from, or null where the note takes none (#866). */
  commentAuthor?: string | null;
  /** Not read-only: replies and new comments are allowed. */
  canComment?: boolean;
  /** The note can be published as a public page (a saved note in a GitHub workspace, #867). */
  canPublish?: boolean;
  /** The note has unsaved changes. */
  dirty?: boolean;
  open: boolean;
  onClose: () => void;
  name: string;
  path: string;
  owner: string;
  repo: string;
  branch: string;
  /** The note has a Git history to show (a GitHub workspace). */
  hasHistory: boolean;
  /** The note on github.com, for a GitHub workspace. */
  githubUrl: string | null;
  /** Toolbar buttons that did not fit in the row. */
  folded: ToolbarItem[];
  /** Places to go from the note that are kept off the bar (the graph). */
  navigate?: ToolbarItem[];
  historyLayout: HistoryLayout;
  onHistoryLayoutChange: (layout: HistoryLayout) => void;
  onExportMarkdown: () => void;
  onExportPdf: () => void;
  onCopy: (what: "url" | "path") => void;
  onRestore: (content: string, sha: string) => void;
  /** The note as it is now, for comparing with a version (#886). */
  currentText?: string;
  /** Puts one passage of a version back (#886). */
  onRestorePart?: (content: string, sha: string) => void;
}) {
  const t = useT();
  const [page, setPage] = useState<"menu" | "history" | "publish" | "comments">("menu");
  const locale = useLocale();
  const comments = useComments({ owner, repo, ref: branch, path }, open && !!commentAuthor);
  const openThreads = comments.file?.threads.filter((th) => !th.resolved).length ?? 0;
  const published = usePublished(owner, repo, path, open && canPublish);
  // Each opening starts from the list.
  const [wasOpen, setWasOpen] = useState(open);
  // Pinned on the workspace home (lib/workspace/home-store.ts). Read when the
  // sheet opens, which is only ever in the browser.
  const [pinned, setPinned] = useState(false);
  if (wasOpen !== open) {
    setWasOpen(open);
    if (open) {
      setPage("menu");
      setPinned(isPinned(owner, repo, path));
    }
  }

  const sections: { title?: string; rows: Row[] }[] = [];
  const toolbarRows = (items: ToolbarItem[], prefix: string): Row[] =>
    items.map((item) => ({
      key: `${prefix}-${item.id}`,
      icon: item.icon,
      label: item.label,
      onSelect: () => {
        onClose();
        item.onSelect();
      },
    }));
  if (navigate.length > 0) {
    sections.push({ title: t("note.options.goTo"), rows: toolbarRows(navigate, "go") });
  }
  if (hasHistory) {
    sections.push({
      rows: [
        {
          key: "history",
          icon: <ClockIcon />,
          label: t("note.options.history"),
          description: t("note.options.history.description"),
          onSelect: () => setPage("history"),
          chevron: true,
        },
      ],
    });
  }
  if (commentAuthor) {
    sections.push({
      rows: [
        {
          key: "comments",
          icon: <BubbleIcon />,
          label: t("comments.title"),
          description: openThreads ? t("comments.openCount", { n: openThreads }) : t("comments.none"),
          onSelect: () => setPage("comments"),
          chevron: true,
        },
      ],
    });
  }
  if (canPublish) {
    sections.push({
      rows: [
        {
          key: "publish",
          icon: <GlobeIcon />,
          label: t("publish.title"),
          description:
            published === null ? t("publish.row") : published ? t("publish.on") : t("publish.off"),
          onSelect: () => setPage("publish"),
          chevron: true,
        },
      ],
    });
  }
  sections.push({
    title: t("note.options.export"),
    rows: [
      { key: "md", icon: <DownloadIcon />, label: t("note.export.markdown"), onSelect: onExportMarkdown },
      { key: "pdf", icon: <PrinterIcon />, label: t("note.export.pdf"), onSelect: onExportPdf },
    ],
  });
  sections.push({
    title: t("note.options.reference"),
    rows: [
      {
        key: "pin",
        icon: <PinIcon filled={pinned} />,
        label: pinned ? t("home.unpin") : t("home.pin"),
        onSelect: () => setPinned(togglePin(owner, repo, path)),
      },
      { key: "url", icon: <LinkIcon />, label: t("copy.url"), onSelect: () => onCopy("url") },
      { key: "path", icon: <CopyIcon />, label: t("copy.path"), onSelect: () => onCopy("path") },
      ...(githubUrl
        ? [{ key: "github", icon: <GitHubMark />, label: t("note.options.openGitHub"), onSelect: onClose, href: githubUrl }]
        : []),
    ],
  });
  if (folded.length > 0) {
    sections.push({
      title: t("note.options.toolbar"),
      rows: toolbarRows(folded, "tb"),
    });
  }

  let index = 0;
  return (
    <BottomSheet
      open={open}
      onClose={onClose}
      label={t("note.options")}
      // Swiped sideways on the history page, back to the menu; on the menu, closed.
      onBack={page !== "menu" ? () => setPage("menu") : onClose}
    >
      <div className="wsd-sheet-pages min-h-0 flex-1" data-page={page}>
        {/* The list. */}
        <div className="wsd-sheet-page flex min-h-0 flex-col" aria-hidden={page !== "menu"} inert={page !== "menu"}>
          <div className="shrink-0 px-5 pb-3">
            <h2 className="truncate text-lg font-semibold text-ink-strong">{name}</h2>
            <p className="truncate font-mono text-xs text-ink-dim">{path}</p>
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-3 pb-8">
            {sections.map((section, si) => (
              <section key={si} className="mb-4">
                {section.title && (
                  <h3
                    className="wsd-sheet-item mb-1 px-3 text-[11px] font-semibold uppercase tracking-wider text-ink-quiet"
                    style={{ "--i": index++ } as CSSProperties}
                  >
                    {section.title}
                  </h3>
                )}
                <div className="overflow-hidden rounded-2xl bg-zinc-900/[0.04] dark:bg-white/[0.05]">
                  {section.rows.map((row) => {
                    const i = index++;
                    const inner = (
                      <>
                        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-surface-raised text-ink-label shadow-sm [&_svg]:h-[18px] [&_svg]:w-[18px]">
                          {row.icon}
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-[15px] text-ink">{row.label}</span>
                          {row.description && (
                            <span className="block truncate text-xs text-ink-dim">{row.description}</span>
                          )}
                        </span>
                        {row.chevron && (
                          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="wsd-sheet-chevron shrink-0 text-ink-quiet" aria-hidden="true">
                            <path d="m9 18 6-6-6-6" />
                          </svg>
                        )}
                      </>
                    );
                    const className =
                      "wsd-sheet-item wsd-sheet-row flex w-full items-center gap-3 border-b border-zinc-900/[0.05] px-3 py-2.5 text-left last:border-b-0 dark:border-white/[0.06]";
                    return row.href ? (
                      <a
                        key={row.key}
                        href={row.href}
                        target="_blank"
                        rel="noopener noreferrer"
                        onClick={row.onSelect}
                        className={className}
                        style={{ "--i": i } as CSSProperties}
                      >
                        {inner}
                      </a>
                    ) : (
                      <button
                        key={row.key}
                        type="button"
                        onClick={row.onSelect}
                        className={className}
                        style={{ "--i": i } as CSSProperties}
                      >
                        {inner}
                      </button>
                    );
                  })}
                </div>
              </section>
            ))}
          </div>
        </div>

        {/* The version history. Mounted only once asked for: it reads the
            history from GitHub, which the list itself has no need of. */}
        <div className="wsd-sheet-page flex min-h-0 flex-col" data-sub="history" aria-hidden={page !== "history"} inert={page !== "history"}>
          {page === "history" && hasHistory && (
            <NoteHistory
              owner={owner}
              repo={repo}
              branch={branch}
              path={path}
              layout={historyLayout}
              onLayoutChange={onHistoryLayoutChange}
              onRestore={onRestore}
              currentText={currentText}
              onRestorePart={onRestorePart}
              onBack={() => setPage("menu")}
            />
          )}
        </div>

        {/* Comments (#866): the list beside the note, for a screen with no room beside it. */}
        <div className="wsd-sheet-page flex min-h-0 flex-col" data-sub="comments" aria-hidden={page !== "comments"} inert={page !== "comments"}>
          {page === "comments" && commentAuthor && (
            <div className="flex min-h-0 flex-1 flex-col">
              <div className="flex shrink-0 items-center gap-2 px-3 pb-3">
                <button type="button" onClick={() => setPage("menu")} aria-label={t("settings.back")} className="rounded-full p-2 text-ink-label hover:bg-fill">
                  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <path d="m15 18-6-6 6-6" />
                  </svg>
                </button>
                <h2 className="text-lg font-semibold text-ink-strong">{t("comments.title")}</h2>
              </div>
              <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 pb-8">
                <CommentThreads owner={owner} repo={repo} gitRef={branch} path={path} author={commentAuthor} canComment={canComment} locale={locale} />
              </div>
            </div>
          )}
        </div>

        {/* Publishing (#867). Mounted only once asked for, like the history. */}
        <div className="wsd-sheet-page flex min-h-0 flex-col" data-sub="publish" aria-hidden={page !== "publish"} inert={page !== "publish"}>
          {page === "publish" && canPublish && (
            <PublishPanel owner={owner} repo={repo} branch={branch} path={path} dirty={dirty} onBack={() => setPage("menu")} />
          )}
        </div>
      </div>
    </BottomSheet>
  );
}

function BubbleIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M21 12a8 8 0 0 1-11.6 7.1L4 20l1-4.6A8 8 0 1 1 21 12Z" />
    </svg>
  );
}

function GlobeIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <circle cx="12" cy="12" r="9" />
      <path d="M3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18" />
    </svg>
  );
}

function ClockIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M3 12a9 9 0 1 0 3-6.7L3 8" />
      <path d="M3 3v5h5" />
      <path d="M12 7v5l3 2" />
    </svg>
  );
}

function GitHubMark() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <path d="M12 .5a12 12 0 0 0-3.8 23.4c.6.1.8-.3.8-.6v-2.2c-3.3.7-4-1.4-4-1.4-.5-1.4-1.3-1.8-1.3-1.8-1.1-.7.1-.7.1-.7 1.2.1 1.8 1.2 1.8 1.2 1.1 1.8 2.8 1.3 3.5 1 .1-.8.4-1.3.8-1.6-2.7-.3-5.5-1.3-5.5-5.9 0-1.3.5-2.4 1.2-3.2-.1-.3-.5-1.5.1-3.2 0 0 1-.3 3.3 1.2a11.5 11.5 0 0 1 6 0C17.3 4.7 18.3 5 18.3 5c.7 1.7.2 2.9.1 3.2.8.8 1.2 1.9 1.2 3.2 0 4.6-2.8 5.6-5.5 5.9.4.4.8 1.1.8 2.2v3.3c0 .3.2.7.8.6A12 12 0 0 0 12 .5Z" />
    </svg>
  );
}
