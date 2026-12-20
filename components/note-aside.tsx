"use client";

import Link from "next/link";
import { useEffect, useLayoutEffect, useMemo, useState } from "react";

import { useHeaderSlot } from "@/components/header-slot-context";
import { CommentThreads } from "@/components/comment-threads";
import { useLocale, useT } from "@/components/i18n";
import { useComments } from "@/lib/comments/comment-store";
import { capabilitiesFor } from "@/lib/workspace/backend";
import { useToast } from "@/components/toast";
import { useWorkspaceNotes } from "@/components/use-workspace-notes";
import { apiReadFile } from "@/lib/workspace/file-api";
import { linkMention, mentionsIn, type Mention } from "@/lib/workspace/mentions";
import { noteAliases } from "@/lib/workspace/aliases";
import { updateNote } from "@/lib/workspace/save-note";
import { updateIndexedNote } from "@/lib/workspace/search-index";
import { resolveNoteTarget } from "@/lib/workspace/resolve";
import { emit } from "@/lib/workspace/events";
import { backlinksIn, type Backlink } from "@/lib/workspace/backlinks";
import { aliasMap } from "@/lib/workspace/aliases";
import { registerAliases as attachAliases } from "@/lib/workspace/resolve";
import type { OutlineItem } from "@/lib/markdown/outline";
import { baseName } from "@/lib/workspace/path";
import { noteHref } from "@/lib/workspace/workspace-ref";
import { storageKey } from "@/lib/branding";

const useBrowserLayoutEffect = typeof window !== "undefined" ? useLayoutEffect : useEffect;

const TOC_STORAGE_KEY = storageKey("tocCollapsed");

type Props = {
  outline: OutlineItem[];
  stats?: { words: number; chars: number };
  /** The open note, so an outline click can say which note to jump within. */
  path: string;
  /** The workspace, for the backlinks below. */
  owner: string;
  repo: string;
  gitRef: string;
};

// Right sidebar: outline and stats. Frontmatter is
// edited inline under the note title (components/note-properties.tsx), so it's
// no longer mirrored here.
// The whole panel can be collapsed, and each section toggled individually.
export function NoteAside({ outline, stats, path, owner, repo, gitRef }: Props) {
  const [collapsed, setCollapsed] = useState(false);
  const headerSlot = useHeaderSlot();
  const t = useT();
  const locale = useLocale();
  // Comments (#866): from the GitHub account, or "local" in a local workspace.
  const commentAuthor = capabilitiesFor(owner, repo).sharing ? (headerSlot?.githubLogin ?? null) : "local";
  const comments = useComments({ owner, repo, ref: gitRef, path }, !!commentAuthor);
  const openComments = comments.file?.threads.filter((th) => !th.resolved).length ?? 0;
  // A comment picked in the note opens the pane, so its thread can be read.
  useEffect(() => {
    const onOpen = () => setCollapsed(false);
    window.addEventListener("axisnote:comments-open", onOpen);
    return () => window.removeEventListener("axisnote:comments-open", onOpen);
  }, []);

  useBrowserLayoutEffect(() => {
    const stored = localStorage.getItem(TOC_STORAGE_KEY);
    if (stored !== null) setCollapsed(stored === "true");
  }, []);

  function handleCollapse(val: boolean) {
    setCollapsed(val);
    localStorage.setItem(TOC_STORAGE_KEY, String(val));
  }

  // `xl`, not `lg`, on both of this file's asides. At lg (1024px) the pane
  // appeared on exactly the width of a landscape iPad, squeezing the note
  // between the sidebar and itself on the device least able to spare the room.
  // 1280 is the first width where three columns leave the middle one readable.
  if (collapsed) {
    return (
      <aside
      // Below the top inset and below the floating controls at the top right
      // of the page (workspace-shell.tsx): 0.75rem down, 2.25rem tall, and a
      // little air — so nothing of the rail sits under them.
      style={{ paddingTop: "calc(var(--wsd-top-inset) + 3.5rem)" }}
      className="wsd-aside-in hidden shrink-0 border-l border-line-subtle xl:flex"
    >
        <button
          type="button"
          onClick={() => handleCollapse(false)}
          title="Show outline"
          aria-label="Show outline"
          className="m-2 h-fit rounded-md p-1.5 touch:min-h-11 touch:min-w-11 touch:grid touch:place-items-center text-ink-quiet hover:bg-fill/60 hover:text-ink-soft"
        >
          <ChevronLeftIcon />
        </button>
      </aside>
    );
  }

  return (
    <aside
      // Clear of the page's top-right controls, as above.
      style={{ paddingTop: "calc(var(--wsd-top-inset) + 3.5rem)" }}
      className="wsd-aside-in hidden w-72 shrink-0 overflow-y-auto border-l border-line-subtle xl:block"
    >
      <div className="flex items-center justify-between px-4 pt-3">
        <span className="text-xs font-semibold uppercase tracking-wide text-ink-quiet">
          Outline
        </span>
        <button
          type="button"
          onClick={() => handleCollapse(true)}
          title="Hide outline"
          aria-label="Hide outline"
          className="rounded-md p-1 touch:min-h-11 touch:min-w-11 touch:grid touch:place-items-center text-ink-quiet hover:bg-fill/60 hover:text-ink-soft"
        >
          <ChevronRightIcon />
        </button>
      </div>

      <div className="space-y-6 p-4 text-sm">
        <Section title="Outline">
          {outline.length === 0 ? (
            <Empty>No headings</Empty>
          ) : (
            <ul className="space-y-1">
              {outline.map((item, i) => (
                <li
                  key={`${item.slug}-${i}`}
                  className="workspace-tree-enter"
                  // Same stagger as the file tree's rows (file-tree.tsx):
                  // 25ms apart, capped at twelve, so a long outline still
                  // finishes arriving rather than counting itself out.
                  style={{ animationDelay: `${Math.min(i, 12) * 25}ms` }}
                >
                  <a
                    href={`#${item.slug}`}
                    onClick={(e) => {
                      // A `#slug` anchor only finds a heading in *rendered*
                      // output, so it worked in read mode and nowhere else —
                      // which is why this panel used to disappear while
                      // editing. Jumping by source line works in both, and it
                      // is the same event a search result uses.
                      e.preventDefault();
                      emit("reveal-line", { path, line: item.line });
                    }}
                    style={{ paddingLeft: `${(item.level - 1) * 10}px` }}
                    className="block truncate py-0.5 touch:min-h-11 touch:content-center text-ink-secondary hover:text-ink"
                    title={item.text}
                  >
                    {item.text}
                  </a>
                </li>
              ))}
            </ul>
          )}
        </Section>

        {stats && (
          <Section title="Stats">
            <dl className="space-y-1 text-xs">
              <div className="flex justify-between">
                <dt className="text-ink-muted">Words</dt>
                <dd className="text-zinc-800 dark:text-zinc-200">{stats.words.toLocaleString()}</dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-ink-muted">Characters</dt>
                <dd className="text-zinc-800 dark:text-zinc-200">{stats.chars.toLocaleString()}</dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-ink-muted">Reading time</dt>
                <dd className="text-zinc-800 dark:text-zinc-200">
                  {Math.max(1, Math.round(stats.words / 200))} min
                </dd>
              </div>
            </dl>
          </Section>
        )}

        {commentAuthor && (
          <Section
            title={openComments ? `${t("comments.title")} · ${openComments}` : t("comments.title")}
            openSignal="axisnote:comments-open"
          >
            <CommentThreads
              owner={owner}
              repo={repo}
              gitRef={gitRef}
              path={path}
              author={commentAuthor}
              canComment={!(headerSlot?.readOnly ?? false)}
              locale={locale}
            />
          </Section>
        )}

        <Section title="Backlinks">
          <Backlinks owner={owner} repo={repo} gitRef={gitRef} path={path} />
        </Section>

        <Section title="Unlinked mentions" defaultOpen={false}>
          <UnlinkedMentions owner={owner} repo={repo} gitRef={gitRef} path={path} />
        </Section>
      </div>
    </aside>
  );
}

/**
 * Every note that links here, with the line it says it on.
 *
 * The notes come from the same index the board and workspace search read, so
 * this costs one tree call on a workspace that has been opened before and
 * nothing at all once it is warm — the reason this could say "coming soon" for
 * so long was that reading every note to answer it used to cost a request per
 * note. The matching is `backlinksIn`, which is the same function the
 * connector's `backlinks` tool answers with, so the two can never disagree.
 */
function Backlinks({
  owner,
  repo,
  gitRef,
  path,
}: {
  owner: string;
  repo: string;
  gitRef: string;
  path: string;
}) {
  const { notes, loading } = useWorkspaceNotes(owner, repo, gitRef);

  const links = useMemo(() => {
    if (!notes) return null;
    // With the notes' aliases, so `[[Alias]]` counts as a link here too.
    const allPaths = attachAliases(
      notes.map((n) => n.path),
      aliasMap(notes),
    );
    const found: Backlink[] = [];
    for (const note of notes) {
      if (note.path === path) continue;
      found.push(...backlinksIn(note.path, note.content, path, allPaths));
    }
    return found;
  }, [notes, path]);

  if (links === null) return <Empty>{loading ? "Reading the workspace…" : "—"}</Empty>;
  if (links.length === 0) return <Empty>Nothing links here</Empty>;

  return (
    <ul className="flex flex-col gap-2">
      {links.map((link, i) => (
        <li key={`${link.from}:${link.line}:${i}`}>
          <Link
            href={noteHref(owner, repo, link.from)}
            className="block rounded-md px-1 py-1 hover:bg-fill/70"
          >
            <span className="block truncate text-xs text-ink-soft">
              {baseName(link.from).replace(/\.md$/i, "")}
            </span>
            {/* The line it is written on, which is what makes a backlink worth
                following: "this note mentions you" says much less than how. */}
            <span className="mt-0.5 block truncate text-[11px] text-ink-faint">
              {link.text}
            </span>
          </Link>
        </li>
      ))}
    </ul>
  );
}

function Section({
  title,
  children,
  defaultOpen = true,
  openSignal,
}: {
  title: string;
  children: React.ReactNode;
  defaultOpen?: boolean;
  /** A window event that opens the section (a comment picked in the note). */
  openSignal?: string;
}) {
  const [open, setOpen] = useState(defaultOpen);
  useEffect(() => {
    if (!openSignal) return;
    const onOpen = () => setOpen(true);
    window.addEventListener(openSignal, onOpen);
    return () => window.removeEventListener(openSignal, onOpen);
  }, [openSignal]);
  return (
    <section>
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        className="mb-2 flex w-full items-center gap-1 touch:min-h-11 text-xs font-semibold uppercase tracking-wide text-ink-quiet hover:text-zinc-600 dark:hover:text-zinc-200"
      >
        <ChevronRightIcon
          className={`transition-transform ${open ? "rotate-90" : ""}`}
        />
        {title}
      </button>
      {open && children}
    </section>
  );
}

/**
 * Where this note's name (or an alias of it) is written in other notes without
 * a link (lib/workspace/mentions.ts), each with a button that makes it one.
 * Collapsed until asked for, like Obsidian's, since it reads every note.
 *
 * Linking reads the note fresh and commits only if the line still says what
 * was listed, guarded by the version just read — a stale list never rewrites
 * a line that has changed.
 */
function UnlinkedMentions({
  owner,
  repo,
  gitRef,
  path,
}: {
  owner: string;
  repo: string;
  gitRef: string;
  path: string;
}) {
  const { notes, loading } = useWorkspaceNotes(owner, repo, gitRef, undefined, { refreshOnFocus: false });
  const readOnly = useHeaderSlot()?.readOnly ?? false;
  const toast = useToast();
  const [busy, setBusy] = useState<string | null>(null);
  // Mentions just linked, hidden at once rather than after the index catches up.
  const [done, setDone] = useState<Set<string>>(() => new Set());

  const name = baseName(path);
  // The name a link should use: the bare name when it reaches this note, the
  // path when another note of the same name would take it.
  const linkName = useMemo(() => {
    if (!notes) return name;
    const paths = notes.map((n) => n.path);
    return resolveNoteTarget(name, paths) === path ? name : path.replace(/\.md$/i, "");
  }, [notes, name, path]);

  const mentions = useMemo(() => {
    if (!notes) return null;
    const self = notes.find((n) => n.path === path);
    const names = [name, ...(self ? noteAliases(self.content) : [])];
    const found: Mention[] = [];
    for (const note of notes) {
      if (note.path === path) continue;
      found.push(...mentionsIn(note.path, note.content, names));
    }
    return found;
  }, [notes, path, name]);

  if (mentions === null) return <Empty>{loading ? "Reading the workspace…" : "—"}</Empty>;
  const shown = mentions.filter((m) => !done.has(`${m.from}:${m.line}`));
  if (shown.length === 0) return <Empty>No unlinked mentions</Empty>;

  async function link(m: Mention) {
    const key = `${m.from}:${m.line}`;
    setBusy(key);
    try {
      const file = await apiReadFile(owner, repo, gitRef, m.from);
      const next = linkMention(file.content, m, linkName);
      if (next === null) {
        toast?.toast("info", `${baseName(m.from)} has changed since this list was made. Open it to link by hand.`);
        return;
      }
      const res = await updateNote({
        owner,
        repo,
        branch: gitRef,
        path: m.from,
        content: next,
        message: `Link mention of ${name} in ${baseName(m.from)}`,
        expectedSha: file.sha,
      });
      updateIndexedNote(owner, repo, gitRef, m.from, next, res.sha);
      setDone((d) => new Set(d).add(key));
    } catch (e) {
      toast?.toast("error", e instanceof Error ? e.message : "Couldn't link this mention.");
    } finally {
      setBusy(null);
    }
  }

  return (
    <ul className="flex flex-col gap-2">
      {shown.map((m) => {
        const key = `${m.from}:${m.line}`;
        const at = m.text.toLowerCase().indexOf(m.match.toLowerCase());
        return (
          <li key={key} className="group/mention flex items-start gap-1">
            <Link
              href={`${noteHref(owner, repo, m.from)}?line=${m.line}`}
              className="block min-w-0 flex-1 rounded-md px-1 py-1 hover:bg-fill/70"
            >
              <span className="block truncate text-xs text-ink-soft">
                {baseName(m.from)}
              </span>
              <span className="mt-0.5 block truncate text-[11px] text-ink-faint">
                {at >= 0 ? (
                  <>
                    {m.text.slice(0, at)}
                    <span className="font-semibold text-ink-detail">
                      {m.text.slice(at, at + m.match.length)}
                    </span>
                    {m.text.slice(at + m.match.length)}
                  </>
                ) : (
                  m.text
                )}
              </span>
            </Link>
            {!readOnly && (
              <button
                type="button"
                disabled={busy !== null}
                onClick={() => void link(m)}
                aria-label={`Link this mention in ${baseName(m.from)}`}
                className="mt-1 shrink-0 rounded-md px-1.5 py-0.5 text-[11px] text-ink-muted hover:bg-fill hover:text-zinc-800 disabled:opacity-50 dark:hover:text-zinc-100"
              >
                {busy === key ? "…" : "Link"}
              </button>
            )}
          </li>
        );
      })}
    </ul>
  );
}

function Empty({ children }: { children: React.ReactNode }) {
  return <p className="text-ink-hint">{children}</p>;
}

function ChevronRightIcon({ className = "" }: { className?: string }) {
  return (
    <svg
      width="14"
      height="14"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden="true"
    >
      <polyline points="9 18 15 12 9 6" />
    </svg>
  );
}

function ChevronLeftIcon({ className = "" }: { className?: string }) {
  return (
    <svg
      width="14"
      height="14"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden="true"
    >
      <polyline points="15 18 9 12 15 6" />
    </svg>
  );
}
