"use client";

// A note's comment threads as a list (#866): beside the note on a wide screen
// (components/note-aside.tsx) and in the note's options sheet on a phone. A
// thread shows the words it is about, its comments, a reply box, and
// resolve / reopen; a comment's author can edit or delete it.
//
// Comment text is shown as text, never rendered as Markdown or HTML.

import { useEffect, useMemo, useRef, useState } from "react";

import { useT } from "@/components/i18n";
import { MAX_COMMENT_CHARS, newId, sortThreads, type Thread } from "@/lib/comments/comments";
import {
  changeComments,
  clearCommentError,
  setActiveThread,
  useComments,
} from "@/lib/comments/comment-store";
import { ChevronRightIcon } from "@/components/workspace-icons";

function when(iso: string, locale: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const mins = Math.round((Date.now() - d.getTime()) / 60000);
  const rtf = new Intl.RelativeTimeFormat(locale, { numeric: "auto" });
  if (Math.abs(mins) < 60) return rtf.format(-mins, "minute");
  if (Math.abs(mins) < 60 * 24) return rtf.format(-Math.round(mins / 60), "hour");
  if (Math.abs(mins) < 60 * 24 * 7) return rtf.format(-Math.round(mins / 1440), "day");
  return d.toLocaleDateString(locale);
}

function Avatar({ login }: { login: string }) {
  return (
    <span
      aria-hidden="true"
      className="grid h-6 w-6 shrink-0 place-items-center rounded-full bg-[color-mix(in_srgb,var(--wsd-accent)_22%,transparent)] text-[11px] font-semibold uppercase text-ink"
    >
      {login.slice(0, 1)}
    </span>
  );
}

export function CommentThreads({
  owner,
  repo,
  gitRef,
  path,
  author,
  canComment,
  locale,
}: {
  owner: string;
  repo: string;
  gitRef: string;
  path: string;
  author: string;
  canComment: boolean;
  locale: string;
}) {
  const t = useT();
  const k = useMemo(() => ({ owner, repo, ref: gitRef, path }), [owner, repo, gitRef, path]);
  const state = useComments(k);
  const [showResolved, setShowResolved] = useState(false);
  const threads = useMemo(() => sortThreads(state.file?.threads ?? [], state.positions), [state.file, state.positions]);
  const open = threads.filter((th) => !th.resolved);
  const resolved = threads.filter((th) => th.resolved);
  const name = path.split("/").pop()!.replace(/\.md$/i, "");
  const display = (login: string) => (login === "local" ? t("comments.you") : login);

  if (state.loading && !state.file) return <p className="px-1 text-[13px] text-ink-muted">{t("comments.loading")}</p>;

  return (
    <div className="space-y-2" data-testid="comment-threads">
      {state.error && (
        <p className="flex items-start gap-2 rounded-lg bg-red-50 px-2 py-1.5 text-[12px] text-red-700 dark:bg-red-950/40 dark:text-red-300">
          <span className="flex-1">{state.error}</span>
          <button type="button" onClick={() => clearCommentError(k)} aria-label={t("comments.dismiss")}>
            ×
          </button>
        </p>
      )}
      {open.length === 0 && (
        <p className="px-1 text-[13px] text-ink-muted">{canComment ? t("comments.emptyHint") : t("comments.empty")}</p>
      )}
      {open.map((th) => (
        <ThreadCard
          key={th.id}
          thread={th}
          active={state.active === th.id}
          detached={!state.positions.has(th.id)}
          k={k}
          author={author}
          canComment={canComment}
          noteName={name}
          display={display}
          locale={locale}
        />
      ))}
      {resolved.length > 0 && (
        <div>
          <button
            type="button"
            onClick={() => setShowResolved((v) => !v)}
            aria-expanded={showResolved}
            className="inline-flex items-center gap-1 px-1 text-[12px] text-ink-muted hover:text-ink"
          >
            <ChevronRightIcon className={`h-3 w-3 transition-transform ${showResolved ? "rotate-90" : ""}`} />
            {t("comments.resolvedCount", { n: resolved.length })}
          </button>
          {showResolved && (
            <div className="mt-1 space-y-2">
              {resolved.map((th) => (
                <ThreadCard
                  key={th.id}
                  thread={th}
                  active={state.active === th.id}
                  detached={!state.positions.has(th.id)}
                  k={k}
                  author={author}
                  canComment={canComment}
                  noteName={name}
                  display={display}
                  locale={locale}
                />
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function ThreadCard({
  thread,
  active,
  detached,
  k,
  author,
  canComment,
  noteName,
  display,
  locale,
}: {
  thread: Thread;
  active: boolean;
  detached: boolean;
  k: { owner: string; repo: string; ref: string; path: string };
  author: string;
  canComment: boolean;
  noteName: string;
  display: (login: string) => string;
  locale: string;
}) {
  const t = useT();
  const [reply, setReply] = useState("");
  const [editing, setEditing] = useState<string | null>(null);
  const [editText, setEditText] = useState("");
  const ref = useRef<HTMLElement>(null);
  useEffect(() => {
    if (active) ref.current?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }, [active]);
  const msg = (key: Parameters<typeof t>[0]) => t(key, { name: noteName });
  const now = () => new Date().toISOString();

  const send = () => {
    const body = reply.trim();
    if (!body) return;
    setReply("");
    void changeComments(
      k,
      { kind: "reply", threadId: thread.id, comment: { id: newId(), author, body: body.slice(0, MAX_COMMENT_CHARS), createdAt: now() } },
      msg("comments.commitReply"),
    ).catch(() => undefined);
  };

  return (
    <article
      ref={ref}
      data-thread={thread.id}
      onClick={() => setActiveThread(k, thread.id)}
      className={`rounded-xl border p-2.5 text-[13px] transition-colors ${
        active ? "border-[var(--wsd-accent)] bg-[color-mix(in_srgb,var(--wsd-accent)_6%,transparent)]" : "border-line-subtle"
      } ${thread.resolved ? "opacity-70" : ""}`}
    >
      <p className="mb-2 line-clamp-2 border-l-2 border-[color-mix(in_srgb,var(--wsd-accent)_60%,transparent)] pl-2 italic text-ink-muted">
        {thread.anchor.quote}
      </p>
      {detached && <p className="mb-2 text-[11px] text-amber-700 dark:text-amber-400">{t("comments.detached")}</p>}
      <ol className="space-y-2">
        {thread.comments.map((c) => (
          <li key={c.id} className="flex gap-2">
            <Avatar login={display(c.author)} />
            <div className="min-w-0 flex-1">
              <p className="flex flex-wrap items-baseline gap-x-1.5 text-[12px]">
                <span className="font-semibold text-ink">{display(c.author)}</span>
                <time dateTime={c.createdAt} className="text-ink-dim">
                  {when(c.createdAt, locale)}
                </time>
                {c.editedAt && <span className="text-ink-dim">{t("comments.edited")}</span>}
              </p>
              {editing === c.id ? (
                <div className="mt-1">
                  <textarea
                    autoFocus
                    value={editText}
                    maxLength={MAX_COMMENT_CHARS}
                    onChange={(e) => setEditText(e.target.value)}
                    aria-label={t("comments.edit")}
                    rows={2}
                    className="w-full resize-none rounded-md border border-line-control bg-transparent px-1.5 py-1 outline-none focus:border-[var(--wsd-accent)]"
                  />
                  <div className="flex justify-end gap-1">
                    <button type="button" onClick={() => setEditing(null)} className="rounded px-2 py-0.5 hover:bg-fill">
                      {t("comments.cancel")}
                    </button>
                    <button
                      type="button"
                      disabled={!editText.trim()}
                      onClick={() => {
                        setEditing(null);
                        void changeComments(
                          k,
                          { kind: "edit", threadId: thread.id, commentId: c.id, body: editText.trim(), at: now(), author },
                          msg("comments.commitEdit"),
                        ).catch(() => undefined);
                      }}
                      className="rounded px-2 py-0.5 font-medium text-[var(--wsd-accent)] hover:bg-fill disabled:opacity-50"
                    >
                      {t("comments.save")}
                    </button>
                  </div>
                </div>
              ) : (
                <p className="whitespace-pre-wrap break-words text-ink">{c.body}</p>
              )}
              {canComment && c.author === author && editing !== c.id && (
                <p className="mt-0.5 flex gap-2 text-[11px] text-ink-dim">
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      setEditing(c.id);
                      setEditText(c.body);
                    }}
                    className="hover:text-ink"
                  >
                    {t("comments.edit")}
                  </button>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      void changeComments(
                        k,
                        { kind: "delete", threadId: thread.id, commentId: c.id, author },
                        msg("comments.commitDelete"),
                      ).catch(() => undefined);
                    }}
                    className="hover:text-red-600"
                  >
                    {t("comments.delete")}
                  </button>
                </p>
              )}
            </div>
          </li>
        ))}
      </ol>
      {thread.resolved && thread.resolvedBy && (
        <p className="mt-2 text-[11px] text-ink-dim">{t("comments.resolvedBy", { name: display(thread.resolvedBy) })}</p>
      )}
      {canComment && (
        <div className="mt-2 space-y-1.5">
          {!thread.resolved && (
            <textarea
              value={reply}
              maxLength={MAX_COMMENT_CHARS}
              onChange={(e) => setReply(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
                  e.preventDefault();
                  send();
                }
              }}
              placeholder={t("comments.reply")}
              aria-label={t("comments.reply")}
              rows={reply ? 2 : 1}
              className="w-full resize-none rounded-md border border-line-control bg-transparent px-2 py-1 outline-none focus:border-[var(--wsd-accent)]"
            />
          )}
          <div className="flex justify-end gap-1">
            {reply.trim() && (
              <button type="button" onClick={send} className="rounded-md bg-[var(--wsd-accent)] px-2.5 py-0.5 font-medium text-white">
                {t("comments.post")}
              </button>
            )}
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                void changeComments(
                  k,
                  { kind: "resolve", threadId: thread.id, resolved: !thread.resolved, by: author, at: now() },
                  msg(thread.resolved ? "comments.commitReopen" : "comments.commitResolve"),
                ).catch(() => undefined);
              }}
              className="rounded-md px-2 py-0.5 text-ink-muted hover:bg-fill hover:text-ink"
            >
              {thread.resolved ? t("comments.reopen") : t("comments.resolve")}
            </button>
          </div>
        </div>
      )}
    </article>
  );
}
