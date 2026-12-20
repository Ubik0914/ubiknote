// Comments on a passage of a note (#866) — the part with no I/O.
//
// A note's comments live beside it, never in it: `.workspace-md/comments/
// <note path>.json`, so the Markdown stays the author's own text. A thread is
// anchored to a passage by the passage's own words (the quote) with a little
// of what came before and after it, the way the W3C's TextQuoteSelector does —
// not by a position, which every edit above it would move. While the quote is
// still in the note, the thread finds it again; once it is gone, the thread is
// shown as detached, with the words it was about.
//
// Every change is an operation applied to the latest file, so two people
// commenting at once both land: the writer that loses the race reads the file
// again and applies its operation to that (comment-store.ts).

import { WORKSPACE_CONFIG_DIR } from "@/lib/workspace/config-dir";

export const COMMENTS_DIR = `${WORKSPACE_CONFIG_DIR}/comments`;
export const MAX_COMMENT_FILE_BYTES = 256 * 1024;
export const MAX_COMMENT_CHARS = 4000;
const CONTEXT_CHARS = 32;

export type Anchor = {
  /** The passage, as read on the page. */
  quote: string;
  /** Up to 32 characters before and after it, to tell repeats apart. */
  prefix: string;
  suffix: string;
};

export type NoteComment = {
  id: string;
  /** GitHub login; "local" in a local workspace. */
  author: string;
  body: string;
  createdAt: string;
  editedAt?: string;
};

export type Thread = {
  id: string;
  anchor: Anchor;
  resolved: boolean;
  /** Who resolved it, and when. */
  resolvedBy?: string;
  resolvedAt?: string;
  comments: NoteComment[];
};

export type CommentFile = { version: 1; note: string; threads: Thread[] };

/** Where a note's comments are kept. */
export function commentPath(notePath: string): string {
  return `${COMMENTS_DIR}/${notePath}.json`;
}

export function isCommentPath(path: string): boolean {
  return path.startsWith(`${COMMENTS_DIR}/`) && path.endsWith(".md.json") && !path.includes("/../");
}

export function emptyFile(note: string): CommentFile {
  return { version: 1, note, threads: [] };
}

const isStr = (v: unknown): v is string => typeof v === "string";

/** The file, checked: anything that is not this shape is refused, not guessed at. */
export function parseCommentFile(text: string, note: string): { ok: true; file: CommentFile } | { ok: false; error: string } {
  if (!text.trim()) return { ok: true, file: emptyFile(note) };
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return { ok: false, error: "Not JSON" };
  }
  const f = raw as Partial<CommentFile>;
  if (!f || typeof f !== "object" || f.version !== 1 || !Array.isArray(f.threads)) {
    return { ok: false, error: "Not a comment file" };
  }
  for (const t of f.threads) {
    const a = t?.anchor;
    if (
      !t ||
      !isStr(t.id) ||
      typeof t.resolved !== "boolean" ||
      !a ||
      !isStr(a.quote) ||
      !isStr(a.prefix) ||
      !isStr(a.suffix) ||
      !Array.isArray(t.comments) ||
      t.comments.some(
        (c) => !c || !isStr(c.id) || !isStr(c.author) || !isStr(c.body) || !isStr(c.createdAt) || c.body.length > MAX_COMMENT_CHARS,
      )
    ) {
      return { ok: false, error: "Malformed thread" };
    }
  }
  return { ok: true, file: { version: 1, note: isStr(f.note) ? f.note : note, threads: f.threads as Thread[] } };
}

export function serializeCommentFile(file: CommentFile): string {
  return `${JSON.stringify(file, null, 2)}\n`;
}

// ── Operations ───────────────────────────────────────────────────────────

export type CommentOp =
  | { kind: "add-thread"; thread: Thread }
  | { kind: "reply"; threadId: string; comment: NoteComment }
  | { kind: "edit"; threadId: string; commentId: string; body: string; at: string; author: string }
  | { kind: "delete"; threadId: string; commentId: string; author: string }
  | { kind: "resolve"; threadId: string; resolved: boolean; by: string; at: string };

/**
 * The file after one operation. An operation on a thread or comment that is
 * no longer there does nothing, and so does editing or deleting someone
 * else's comment. A thread whose last comment is deleted goes with it.
 */
export function applyOp(file: CommentFile, op: CommentOp): CommentFile {
  const threads = file.threads;
  switch (op.kind) {
    case "add-thread":
      if (threads.some((t) => t.id === op.thread.id)) return file;
      return { ...file, threads: [...threads, op.thread] };
    case "reply":
      return {
        ...file,
        threads: threads.map((t) =>
          t.id === op.threadId && !t.comments.some((c) => c.id === op.comment.id)
            ? { ...t, comments: [...t.comments, op.comment] }
            : t,
        ),
      };
    case "edit":
      return {
        ...file,
        threads: threads.map((t) =>
          t.id !== op.threadId
            ? t
            : {
                ...t,
                comments: t.comments.map((c) =>
                  c.id === op.commentId && c.author === op.author ? { ...c, body: op.body, editedAt: op.at } : c,
                ),
              },
        ),
      };
    case "delete":
      return {
        ...file,
        threads: threads
          .map((t) =>
            t.id !== op.threadId
              ? t
              : { ...t, comments: t.comments.filter((c) => !(c.id === op.commentId && c.author === op.author)) },
          )
          .filter((t) => t.comments.length > 0),
      };
    case "resolve":
      return {
        ...file,
        threads: threads.map((t) =>
          t.id !== op.threadId
            ? t
            : op.resolved
              ? { ...t, resolved: true, resolvedBy: op.by, resolvedAt: op.at }
              : { ...t, resolved: false, resolvedBy: undefined, resolvedAt: undefined },
        ),
      };
  }
}

export function newId(): string {
  const rnd = typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : `${Math.random()}`.slice(2);
  return rnd.replace(/-/g, "").slice(0, 12);
}

// ── Anchoring ────────────────────────────────────────────────────────────

/** Runs of whitespace as one space: the page's text and a selection's differ there. */
export function normalizeSpace(s: string): string {
  return s.replace(/\s+/g, " ");
}

/** The anchor for `text.slice(start, end)`. */
export function anchorAt(text: string, start: number, end: number): Anchor {
  return {
    quote: text.slice(start, end),
    prefix: text.slice(Math.max(0, start - CONTEXT_CHARS), start),
    suffix: text.slice(end, end + CONTEXT_CHARS),
  };
}

function commonSuffix(a: string, b: string): number {
  let n = 0;
  while (n < a.length && n < b.length && a[a.length - 1 - n] === b[b.length - 1 - n]) n++;
  return n;
}

function commonPrefix(a: string, b: string): number {
  let n = 0;
  while (n < a.length && n < b.length && a[n] === b[n]) n++;
  return n;
}

/**
 * Where an anchor's passage is in `text` now: the occurrence of the quote
 * whose surroundings best match the ones it was written with. Null when the
 * quote is not in the text any more.
 */
export function locate(text: string, anchor: Anchor): { start: number; end: number } | null {
  const quote = anchor.quote;
  if (!quote) return null;
  let best: { start: number; score: number } | null = null;
  for (let at = text.indexOf(quote); at >= 0; at = text.indexOf(quote, at + 1)) {
    const before = text.slice(Math.max(0, at - anchor.prefix.length), at);
    const after = text.slice(at + quote.length, at + quote.length + anchor.suffix.length);
    const score = commonSuffix(before, anchor.prefix) + commonPrefix(after, anchor.suffix);
    if (!best || score > best.score) best = { start: at, score };
  }
  return best ? { start: best.start, end: best.start + quote.length } : null;
}

/** Threads in the order they read: by where they are, detached ones last. */
export function sortThreads(threads: readonly Thread[], positions: ReadonlyMap<string, number>): Thread[] {
  return [...threads].sort((a, b) => {
    const pa = positions.get(a.id) ?? Infinity;
    const pb = positions.get(b.id) ?? Infinity;
    if (pa !== pb) return pa - pb;
    return (a.comments[0]?.createdAt ?? "").localeCompare(b.comments[0]?.createdAt ?? "");
  });
}
