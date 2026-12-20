"use client";

// Comments in the note itself (#866), in read mode: the passages that have
// threads are highlighted (the CSS Custom Highlight API — nothing is added to
// the note's markup), clicking one opens its thread, and selecting text offers
// to start a new one.
//
// The anchors are found again in the page's text (lib/comments/comments.ts,
// `locate`) every time the note is drawn, so an edit above a passage does not
// lose its thread.

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";

import { useT } from "@/components/i18n";
import { anchorAt, locate, newId, MAX_COMMENT_CHARS } from "@/lib/comments/comments";
import { changeComments, setActiveThread, setThreadPositions, useComments } from "@/lib/comments/comment-store";

type TextIndex = { text: string; nodes: { node: Text; start: number }[] };

function indexText(root: Element): TextIndex {
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  const nodes: { node: Text; start: number }[] = [];
  let text = "";
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    const t = n as Text;
    // Text the reader does not see as part of the note: buttons' labels,
    // hidden heading anchors.
    const parent = t.parentElement;
    if (parent?.closest("button, [aria-hidden='true'], script, style")) continue;
    nodes.push({ node: t, start: text.length });
    text += t.data;
  }
  return { text, nodes };
}

function offsetOf(index: TextIndex, container: Node, offset: number): number | null {
  if (container.nodeType === Node.TEXT_NODE) {
    const hit = index.nodes.find((n) => n.node === container);
    return hit ? hit.start + offset : null;
  }
  // An element boundary: the first indexed text that starts at or after it.
  const at = document.createRange();
  at.setStart(container, offset);
  for (const n of index.nodes) {
    if (at.comparePoint(n.node, 0) >= 0) return n.start;
  }
  return index.text.length;
}

function rangeFor(index: TextIndex, start: number, end: number): Range | null {
  const find = (at: number, isEnd: boolean) => {
    for (let i = 0; i < index.nodes.length; i++) {
      const n = index.nodes[i];
      const len = n.node.data.length;
      if (at < n.start + len || (isEnd && at === n.start + len)) return { node: n.node, offset: at - n.start };
    }
    return null;
  };
  const a = find(start, false);
  const b = find(end, true);
  if (!a || !b) return null;
  const r = document.createRange();
  r.setStart(a.node, a.offset);
  r.setEnd(b.node, b.offset);
  return r;
}

type HighlightRegistry = { set(name: string, h: unknown): void; delete(name: string): void };
function highlights(): HighlightRegistry | null {
  const css = (globalThis as { CSS?: { highlights?: HighlightRegistry } }).CSS;
  return css?.highlights && typeof (globalThis as { Highlight?: unknown }).Highlight === "function" ? css.highlights : null;
}
function makeHighlight(ranges: Range[]): unknown {
  const H = (globalThis as unknown as { Highlight: new (...r: Range[]) => unknown }).Highlight;
  return new H(...ranges);
}

/**
 * Where a range ends, in the scroll box's own content coordinates — what an
 * absolutely positioned child of the (positioned) box is placed by, so that
 * it scrolls with the text rather than being moved after it.
 */
function placeIn(box: HTMLElement, r: Range): { x: number; y: number } | null {
  const rect = r.getBoundingClientRect();
  // A range whose text was taken out of the page measures as nothing.
  if (rect.width === 0 && rect.height === 0) return null;
  const b = box.getBoundingClientRect();
  return {
    x: rect.right - b.left - box.clientLeft + box.scrollLeft,
    y: rect.bottom - b.top - box.clientTop + box.scrollTop + 6,
  };
}

function caretOffset(index: TextIndex, x: number, y: number): number | null {
  const doc = document as Document & {
    caretPositionFromPoint?: (x: number, y: number) => { offsetNode: Node; offset: number } | null;
    caretRangeFromPoint?: (x: number, y: number) => Range | null;
  };
  const pos = doc.caretPositionFromPoint?.(x, y);
  if (pos) return offsetOf(index, pos.offsetNode, pos.offset);
  const r = doc.caretRangeFromPoint?.(x, y);
  return r ? offsetOf(index, r.startContainer, r.startOffset) : null;
}

export function CommentLayer({
  container,
  owner,
  repo,
  gitRef,
  path,
  author,
  canComment,
  content,
}: {
  /** The read view's scroll box; the note's text is its first `article`. */
  container: HTMLElement | null;
  owner: string;
  repo: string;
  gitRef: string;
  path: string;
  author: string;
  /** Not read-only: selecting text offers a new thread. */
  canComment: boolean;
  /** The rendered Markdown, so the anchors are found again when it changes. */
  content: string;
}) {
  const t = useT();
  const k = useMemo(() => ({ owner, repo, ref: gitRef, path }), [owner, repo, gitRef, path]);
  const state = useComments(k);
  const indexRef = useRef<TextIndex | null>(null);
  const rangesRef = useRef<Map<string, Range>>(new Map());
  const [version, setVersion] = useState(0);
  type Pick = { x: number; y: number; start: number; end: number; quote: string };
  const [pick, setPick] = useState<Pick | null>(null);
  const [composer, setComposer] = useState<Pick | null>(null);
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  // The pick and the composer live inside the read view's scroll box
  // (`position: relative`), placed under their passage in the box's content
  // coordinates, so the browser scrolls them with the text — in the same
  // frame, on the compositor — instead of script moving them after each
  // scroll event, a frame or two behind. Only a change of layout (a resize,
  // the note redrawn) has them measured again.
  type Spot = { for: Pick; x: number; y: number };
  const [spot, setSpot] = useState<Spot | null>(null);

  const article = useCallback(
    () => container?.querySelector<HTMLElement>("article.websidian-prose") ?? null,
    [container],
  );

  // Redraw the highlights whenever the note's text changes on screen.
  useEffect(() => {
    const root = article();
    if (!root) return;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const obs = new MutationObserver(() => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => setVersion((v) => v + 1), 120);
    });
    obs.observe(root, { subtree: true, childList: true, characterData: true });
    return () => {
      obs.disconnect();
      if (timer) clearTimeout(timer);
    };
  }, [article, content]);

  useEffect(() => {
    const root = article();
    const reg = highlights();
    if (!root) return;
    const index = indexText(root);
    indexRef.current = index;
    const ranges = new Map<string, Range>();
    const positions = new Map<string, number>();
    const open: Range[] = [];
    const resolved: Range[] = [];
    for (const th of state.file?.threads ?? []) {
      const at = locate(index.text, th.anchor);
      if (!at) continue;
      const r = rangeFor(index, at.start, at.end);
      if (!r) continue;
      ranges.set(th.id, r);
      positions.set(th.id, at.start);
      (th.resolved ? resolved : open).push(r);
    }
    rangesRef.current = ranges;
    setThreadPositions(k, positions);
    if (reg) {
      reg.set("axisnote-comment", makeHighlight(open));
      const activeRange = state.active ? ranges.get(state.active) : undefined;
      if (activeRange) reg.set("axisnote-comment-active", makeHighlight([activeRange]));
      else reg.delete("axisnote-comment-active");
    }
  }, [article, state.file, state.active, version, content, k]);

  useEffect(
    () => () => {
      const reg = highlights();
      reg?.delete("axisnote-comment");
      reg?.delete("axisnote-comment-active");
    },
    [],
  );

  // A thread picked in the list: bring its passage into view.
  const lastActive = useRef<string | null>(null);
  useEffect(() => {
    if (!state.active || state.active === lastActive.current) {
      lastActive.current = state.active;
      return;
    }
    lastActive.current = state.active;
    const r = rangesRef.current.get(state.active);
    if (!r || !container) return;
    const rect = r.getBoundingClientRect();
    const box = container.getBoundingClientRect();
    if (rect.top < box.top + 40 || rect.bottom > box.bottom - 40) {
      container.scrollBy({ top: rect.top - box.top - box.height / 3, behavior: "smooth" });
    }
  }, [state.active, container]);

  // Clicking a highlighted passage opens its thread.
  useEffect(() => {
    const root = article();
    if (!root) return;
    const onClick = (e: MouseEvent) => {
      if ((e.target as Element | null)?.closest("a, button, input, textarea, summary")) return;
      if (!window.getSelection()?.isCollapsed) return;
      const index = indexRef.current;
      if (!index) return;
      const at = caretOffset(index, e.clientX, e.clientY);
      if (at === null) return;
      for (const [id, r] of rangesRef.current) {
        const start = offsetOf(index, r.startContainer, r.startOffset) ?? -1;
        const end = offsetOf(index, r.endContainer, r.endOffset) ?? -1;
        if (at >= start && at <= end) {
          setActiveThread(k, id);
          window.dispatchEvent(new CustomEvent("axisnote:comments-open"));
          return;
        }
      }
    };
    root.addEventListener("click", onClick);
    return () => root.removeEventListener("click", onClick);
  }, [article, k, version]);

  // Selecting text offers "Comment".
  useEffect(() => {
    if (!canComment) return;
    const onSel = () => {
      const root = article();
      const sel = window.getSelection();
      if (!root || !sel || sel.isCollapsed || sel.rangeCount === 0) {
        setPick(null);
        return;
      }
      const r = sel.getRangeAt(0);
      if (!root.contains(r.commonAncestorContainer)) {
        setPick(null);
        return;
      }
      const index = indexText(root);
      indexRef.current = index;
      let start = offsetOf(index, r.startContainer, r.startOffset);
      let end = offsetOf(index, r.endContainer, r.endOffset);
      if (start === null || end === null || end <= start) {
        setPick(null);
        return;
      }
      // Trim the whitespace a drag picks up at either end.
      while (start < end && /\s/.test(index.text[start])) start++;
      while (end > start && /\s/.test(index.text[end - 1])) end--;
      if (end - start < 1) {
        setPick(null);
        return;
      }
      const at = container ? placeIn(container, r) : null;
      if (!at) {
        setPick(null);
        return;
      }
      setPick({ ...at, start, end, quote: index.text.slice(start, end) });
    };
    document.addEventListener("selectionchange", onSel);
    return () => document.removeEventListener("selectionchange", onSel);
  }, [canComment, article, container]);

  // Measure the passage again when the layout under it changes: the window
  // or the pane resized (a sidebar opened, a phone turned), or the note was
  // drawn again. Scrolling needs nothing, see above.
  const anchor = composer ?? pick;
  useEffect(() => {
    if (!anchor || !container) return;
    const place = () => {
      const index = indexRef.current;
      const r = index ? rangeFor(index, anchor.start, anchor.end) : null;
      const at = r ? placeIn(container, r) : null;
      if (at) setSpot({ for: anchor, ...at });
    };
    const resized = new ResizeObserver(place);
    resized.observe(container);
    const content = container.querySelector("article.websidian-prose");
    if (content) resized.observe(content);
    return () => resized.disconnect();
  }, [anchor, container, version]);

  const at = anchor ? (spot?.for === anchor ? spot : anchor) : null;
  const width = container?.clientWidth ?? 0;

  const submit = async () => {
    if (!composer || !draft.trim() || busy) return;
    const index = indexRef.current;
    if (!index) return;
    const anchor = anchorAt(index.text, composer.start, composer.end);
    const id = newId();
    const now = new Date().toISOString();
    setBusy(true);
    const job = changeComments(
      k,
      {
        kind: "add-thread",
        thread: {
          id,
          anchor,
          resolved: false,
          comments: [{ id: newId(), author, body: draft.trim().slice(0, MAX_COMMENT_CHARS), createdAt: now }],
        },
      },
      t("comments.commitNew", { name: path.split("/").pop()!.replace(/\.md$/i, "") }),
    );
    setActiveThread(k, id);
    setComposer(null);
    setDraft("");
    window.getSelection()?.removeAllRanges();
    window.dispatchEvent(new CustomEvent("axisnote:comments-open"));
    await job.catch(() => undefined);
    setBusy(false);
  };

  if (!container || !at) return null;
  return createPortal(
    <>
      {pick && !composer && (
        <button
          type="button"
          // Keeps the selection: a mousedown on a button would clear it first.
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => {
            setComposer(pick);
            setPick(null);
          }}
          style={{ left: Math.max(120, Math.min(at.x, width - 12)), top: at.y }}
          className="wsd-glass wsd-glass-lift absolute z-[56] -translate-x-full rounded-full border px-3 py-1 text-[13px] font-medium text-ink shadow-lg"
          data-testid="comment-pick"
        >
          {t("comments.add")}
        </button>
      )}
      {composer && (
        <div
          role="dialog"
          aria-label={t("comments.new")}
          style={{ left: Math.max(12, Math.min(at.x - 300, width - 332)), top: at.y }}
          className="wsd-glass wsd-glass-thick wsd-glass-lift absolute z-[57] w-80 rounded-xl border p-3 shadow-xl"
        >
          <p className="mb-2 line-clamp-2 border-l-2 border-[var(--wsd-accent)] pl-2 text-[12px] italic text-ink-muted">
            {composer.quote}
          </p>
          <textarea
            autoFocus
            value={draft}
            maxLength={MAX_COMMENT_CHARS}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
                e.preventDefault();
                void submit();
              } else if (e.key === "Escape") {
                e.preventDefault();
                setComposer(null);
              }
            }}
            placeholder={t("comments.placeholder")}
            aria-label={t("comments.new")}
            rows={3}
            className="w-full resize-none rounded-lg border border-line-control bg-white/70 px-2 py-1.5 text-sm outline-none focus:border-[var(--wsd-accent)] dark:bg-zinc-900/70"
          />
          <div className="mt-2 flex items-center justify-end gap-2">
            <span className="mr-auto text-[11px] text-ink-dim">⌘↵</span>
            <button type="button" onClick={() => setComposer(null)} className="rounded-md px-2.5 py-1 text-sm hover:bg-fill">
              {t("comments.cancel")}
            </button>
            <button
              type="button"
              disabled={!draft.trim() || busy}
              onClick={() => void submit()}
              className="rounded-md bg-[var(--wsd-accent)] px-2.5 py-1 text-sm font-medium text-white disabled:opacity-50"
            >
              {t("comments.post")}
            </button>
          </div>
        </div>
      )}
    </>,
    container,
  );
}
