"use client";

import { Prec, type Extension } from "@codemirror/state";
import { keymap } from "@codemirror/view";
import * as decoding from "lib0/decoding";
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { yCollab, yUndoManagerKeymap } from "y-codemirror.next";
import { Awareness, applyAwarenessUpdate, encodeAwarenessUpdate, removeAwarenessStates } from "y-protocols/awareness";
import * as Y from "yjs";

import { collabUndo } from "@/lib/markdown/collab-undo";
import {
  colorFor,
  leaderOf,
  POLL_ACTIVE_MS,
  POLL_IDLE_MS,
  type CollabPeer,
  type CollabResponse,
  type CommittedInfo,
} from "@/lib/workspace/collab";

/**
 * This tab's part in a note's live co-editing (lib/workspace/collab.ts).
 *
 * While `enabled`, the tab joins the note's room — once `canJoin` says the
 * buffer has nothing unsaved that the room would not know about — and from
 * then on keeps a Yjs document in step with it by polling. What it gives back:
 *
 * - `extension`, the CodeMirror binding (text and remote cursors), once the
 *   room's document is this tab's buffer; null before that and when off.
 * - `onText` is called with the whole text whenever the shared document
 *   changes by any route other than this tab's editor — somebody else typed,
 *   or the room's document replaced the buffer on joining. The caller makes
 *   it the buffer.
 * - `text` changes that did not come from the editor (a ticked box, a reverted
 *   edit) are pushed into the shared document as the span that differs.
 * - Who leads: `amLeader` / `othersEditing` say whether this tab commits.
 * - `onCommitted` is told of every commit another tab made from the room, and
 *   `reportCommitted` tells the room of this tab's own.
 *
 * Anything the server refuses (no write access, the shared store out of
 * reach) turns it off for the rest of the note's visit: `status` becomes
 * "unavailable" and the ordinary guarded save carries on alone.
 */
export function useCollab({
  owner,
  repo,
  path,
  sha,
  login,
  editing,
  enabled,
  canJoin,
  text,
  onText,
  onCommitted,
}: {
  owner: string;
  repo: string;
  path: string;
  sha: string | null;
  login: string | null;
  editing: boolean;
  enabled: boolean;
  /** Nothing unsaved: the room's document can replace the buffer. */
  canJoin: boolean;
  text: string;
  onText: (text: string) => void;
  onCommitted: (info: CommittedInfo) => void;
}) {
  const [status, setStatus] = useState<"off" | "joining" | "live" | "unavailable">("off");
  const [extension, setExtension] = useState<Extension | null>(null);
  const [peers, setPeers] = useState<CollabPeer[]>([]);
  const [selfId, setSelfId] = useState<number | null>(null);

  // Everything the loop reads, current without restarting it.
  const live = useRef({ owner, repo, path, sha, login, editing, onText, onCommitted });
  useEffect(() => {
    live.current = { owner, repo, path, sha, login, editing, onText, onCommitted };
  });

  // The buffer as last rendered; joining seeds an empty room with it.
  const textRef = useRef(text);
  const pendingCommitted = useRef<CommittedInfo | null>(null);

  const session = useRef<{
    doc: Y.Doc;
    ytext: Y.Text;
    awareness: Awareness;
    /** The text last known to equal the shared document. */
    synced: string;
    pending: Uint8Array[];
    lastCommittedSha: string | null;
    kick: () => void;
  } | null>(null);

  const unavailable = status === "unavailable";
  const run = enabled && !unavailable && !!login;
  const joinable = run && canJoin;

  // The session: from joining to leaving. Keyed on the note; `joinable`
  // starts it, losing `run` ends it (not losing `canJoin` — once in the room,
  // the buffer *is* the room's, unsaved or not).
  const [started, setStarted] = useState(false);
  if (joinable && !started) setStarted(true);
  if (!run && started) setStarted(false);

  useEffect(() => {
    if (!started) return;
    let stopped = false;
    let timer: number | null = null;
    let since = -1;
    let inFlight = false;
    const client = randomClientId();
    const origin = live.current;
    const { color, light } = colorFor(origin.login ?? "?");

    let doc = new Y.Doc();
    let ytext = doc.getText("note");
    let awareness = new Awareness(doc);
    const LOCAL = "local-text";

    function wire() {
      awareness.setLocalStateField("user", { name: origin.login, color, colorLight: light });
      awareness.setLocalStateField("editing", live.current.editing);
      doc.on("update", (u: Uint8Array, from: unknown) => {
        if (from === "remote") return;
        session.current?.pending.push(u);
        if (from !== "seed") scheduleFlush();
      });
      ytext.observe((event) => {
        const from = event.transaction.origin;
        // The editor's own changes are the editor's business; anything else
        // — another tab, a change pushed in from outside the editor — is the
        // buffer's news.
        if (from !== "remote" && from !== LOCAL) return;
        const next = ytext.toString();
        if (session.current) session.current.synced = next;
        live.current.onText(next);
      });
    }

    function snapshotPeers(blobs: string[] | undefined) {
      // Who answered this time: the client ids at the head of each blob.
      const here = new Set<number>();
      for (const b of blobs ?? []) {
        try {
          const dec = decoding.createDecoder(fromB64(b));
          const n = decoding.readVarUint(dec);
          for (let i = 0; i < n; i++) {
            here.add(decoding.readVarUint(dec));
            decoding.readVarUint(dec);
            decoding.readVarString(dec);
          }
        } catch {
          // A blob this client cannot read names nobody.
        }
      }
      const states = awareness.getStates();
      const out: CollabPeer[] = [];
      for (const id of here) {
        if (id === doc.clientID) continue;
        const s = states.get(id) as { user?: { name?: string }; editing?: boolean } | undefined;
        if (!s) continue;
        out.push({ id, login: s.user?.name ?? "", editing: s.editing === true });
      }
      out.sort((a, b) => a.id - b.id);
      setPeers((prev) =>
        prev.length === out.length && prev.every((p, i) => p.id === out[i].id && p.editing === out[i].editing)
          ? prev
          : out,
      );
      return out.length;
    }

    let flushTimer: number | null = null;
    let othersHere = 0;
    function scheduleFlush() {
      if (othersHere === 0 || flushTimer !== null) return;
      flushTimer = window.setTimeout(() => {
        flushTimer = null;
        void poll();
      }, 120);
    }

    async function send(body: Record<string, unknown>, keepalive = false): Promise<CollabResponse | null> {
      const cur = live.current;
      const res = await fetch("/api/workspace/collab", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ owner: cur.owner, repo: cur.repo, client, path: cur.path, sha: cur.sha, ...body }),
        cache: "no-store",
        keepalive,
      });
      if (res.status === 403 || res.status === 400 || res.status === 503 || res.status === 404) {
        setStatus("unavailable");
        stopped = true;
        return null;
      }
      if (!res.ok) throw new Error(`collab ${res.status}`);
      return (await res.json()) as CollabResponse;
    }

    function takePending(): string | undefined {
      const s = session.current;
      if (!s || s.pending.length === 0) return undefined;
      const merged = s.pending.length === 1 ? s.pending[0] : Y.mergeUpdates(s.pending);
      s.pending = [];
      return toB64(merged);
    }

    function applyResponse(data: CollabResponse) {
      if (data.state) Y.applyUpdate(doc, fromB64(data.state), "remote");
      for (const u of data.updates ?? []) Y.applyUpdate(doc, fromB64(u), "remote");
      for (const a of data.awareness ?? []) {
        try {
          applyAwarenessUpdate(awareness, fromB64(a), "remote");
        } catch {
          // A malformed cursor is just not drawn.
        }
      }
      othersHere = snapshotPeers(data.awareness);
      since = data.seq;
      const c = data.committed;
      const s = session.current;
      if (c && s && c.sha !== s.lastCommittedSha) {
        s.lastCommittedSha = c.sha;
        live.current.onCommitted(c);
      }
    }

    async function join() {
      setStatus("joining");
      const first = await send({ since: -1 });
      if (!first || stopped) return;
      if (first.empty) {
        // An empty room: this tab's buffer is the document.
        ytext.insert(0, textRef.current);
        const seed = toB64(Y.encodeStateAsUpdate(doc));
        const second = await send({ since: -1, seed });
        if (!second || stopped) return;
        if (second.state) {
          // Another tab seeded first: drop this copy, take theirs.
          awareness.destroy();
          doc.destroy();
          doc = new Y.Doc();
          ytext = doc.getText("note");
          awareness = new Awareness(doc);
          Y.applyUpdate(doc, fromB64(second.state), "remote");
        }
        startSession();
        applyResponse({ ...second, state: undefined });
      } else {
        if (first.state) Y.applyUpdate(doc, fromB64(first.state), "remote");
        startSession();
        applyResponse({ ...first, state: undefined });
      }
      const s = session.current!;
      s.synced = ytext.toString();
      // The room's document is the buffer now. Usually the same text.
      if (s.synced !== textRef.current) live.current.onText(s.synced);
      const undoManager = new Y.UndoManager(ytext);
      setExtension([
        yCollab(ytext, awareness, { undoManager }),
        Prec.high(keymap.of(yUndoManagerKeymap)),
        collabUndo.of({
          undo: () => {
            undoManager.undo();
            return true;
          },
          redo: () => {
            undoManager.redo();
            return true;
          },
        }),
      ]);
      setSelfId(doc.clientID);
      setStatus("live");
    }

    function startSession() {
      session.current = {
        doc,
        ytext,
        awareness,
        synced: ytext.toString(),
        pending: [],
        lastCommittedSha: null,
        kick: () => void poll(),
      };
      wire();
    }

    let failures = 0;
    async function poll() {
      if (stopped || inFlight || !session.current) return;
      if (document.visibilityState === "hidden") return schedule();
      inFlight = true;
      const update = takePending();
      try {
        awareness.setLocalStateField("editing", live.current.editing);
        const body: Record<string, unknown> = {
          since,
          update,
          awareness: toB64(encodeAwarenessUpdate(awareness, [doc.clientID])),
        };
        if (pendingCommitted.current) {
          body.committed = pendingCommitted.current;
          pendingCommitted.current = null;
        }
        const data = await send(body);
        if (!data || stopped) return;
        applyResponse(data);
        failures = 0;
      } catch {
        // Not sent: keep the changes for the next poll. Yjs takes repeats.
        if (update) session.current?.pending.unshift(fromB64(update));
        failures += 1;
      } finally {
        inFlight = false;
        schedule();
      }
    }

    function schedule() {
      if (stopped) return;
      if (timer !== null) window.clearTimeout(timer);
      const base = othersHere > 0 ? POLL_ACTIVE_MS : POLL_IDLE_MS;
      timer = window.setTimeout(() => void poll(), base * Math.min(8, 2 ** failures));
    }

    function leave() {
      const update = takePending();
      void send({ since, update, leave: true }, true).catch(() => {});
    }

    void (async () => {
      try {
        await join();
        if (!stopped) schedule();
      } catch {
        setStatus("unavailable");
      }
    })();

    function onVisibility() {
      if (document.visibilityState === "visible") void poll();
    }
    function onPageHide() {
      leave();
    }
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("pagehide", onPageHide);
    return () => {
      stopped = true;
      if (timer !== null) window.clearTimeout(timer);
      if (flushTimer !== null) window.clearTimeout(flushTimer);
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("pagehide", onPageHide);
      if (session.current) leave();
      removeAwarenessStates(awareness, [doc.clientID], "local");
      awareness.destroy();
      doc.destroy();
      session.current = null;
      setExtension(null);
      setPeers([]);
      setSelfId(null);
      setStatus((s) => (s === "unavailable" ? s : "off"));
    };
    // The note's identity starts a session; everything else is read live.
  }, [started, owner, repo, path]);

  // A different note is a different visit: try again even after a refusal.
  const [visit, setVisit] = useState(`${owner}/${repo}/${path}`);
  if (visit !== `${owner}/${repo}/${path}`) {
    setVisit(`${owner}/${repo}/${path}`);
    if (unavailable) setStatus("off");
  }

  // Buffer changes from outside the editor go into the shared document as
  // the span that changed since the two last agreed. A layout effect, so it
  // runs before the editor's own (passive) effects in the same commit: the
  // editor binds to the shared document only once it holds the buffer.
  useLayoutEffect(() => {
    textRef.current = text;
    const s = session.current;
    if (!s || status !== "live") return;
    const shared = s.ytext.toString();
    if (text === shared) {
      s.synced = text;
      return;
    }
    const from = s.synced;
    if (text === from) return; // the shared document moved; `onText` brings it
    const d = spanDiff(from, text);
    s.doc.transact(() => {
      if (d.remove > 0) s.ytext.delete(d.at, d.remove);
      if (d.insert) s.ytext.insert(d.at, d.insert);
    }, "local-text");
  }, [text, status]);

  const reportCommitted = useCallback((info: CommittedInfo) => {
    const s = session.current;
    if (!s) return;
    pendingCommitted.current = info;
    s.lastCommittedSha = info.sha;
    s.kick();
  }, []);

  const self: CollabPeer | null = selfId === null ? null : { id: selfId, login: login ?? "", editing };
  const leader = leaderOf(self ? [self, ...peers] : peers);
  const isLive = status === "live";
  return {
    status,
    extension: isLive ? extension : null,
    peers,
    /** Somebody else is editing in the room right now. */
    othersEditing: isLive && peers.some((p) => p.editing),
    /** This tab commits for the room (or is alone in it). */
    amLeader: !isLive || leader === null || leader === selfId,
    /** The last commit made from the room by any tab, this one included. */
    lastCommittedSha: () => session.current?.lastCommittedSha ?? null,
    reportCommitted,
  };
}

/** The one span where `b` differs from `a`. */
export function spanDiff(a: string, b: string): { at: number; remove: number; insert: string } {
  let start = 0;
  const max = Math.min(a.length, b.length);
  while (start < max && a.charCodeAt(start) === b.charCodeAt(start)) start++;
  let end = 0;
  while (end < max - start && a.charCodeAt(a.length - 1 - end) === b.charCodeAt(b.length - 1 - end)) end++;
  return { at: start, remove: a.length - start - end, insert: b.slice(start, b.length - end) };
}

function randomClientId(): string {
  const bytes = new Uint8Array(12);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

function toB64(bytes: Uint8Array): string {
  let s = "";
  for (let i = 0; i < bytes.length; i += 0x8000) {
    s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  return btoa(s);
}

function fromB64(s: string): Uint8Array {
  const bin = atob(s);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}
