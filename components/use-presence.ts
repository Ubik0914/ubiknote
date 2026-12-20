"use client";

import { useEffect, useMemo, useRef, useState } from "react";

import {
  collaboratorsOn,
  freshEntries,
  HEARTBEAT_MS,
  needsRecheck,
  type Collaborator,
  type PresenceEntry,
  type PresenceState,
} from "@/lib/workspace/presence";

/**
 * This tab's presence on a note, and everybody else's (lib/workspace/presence.ts).
 *
 * Sends a heartbeat when the note, the mode or the version changes and every
 * {@link HEARTBEAT_MS} while the tab is in front; says goodbye when the tab
 * leaves the note, hides or closes. Hidden tabs send nothing, so a tab left in
 * the background drops out of everybody's row after a few heartbeats instead
 * of claiming to be "editing" all afternoon.
 *
 * `onVersionNews` is called when another tab on this note holds a version this
 * one does not. The caller asks the remote then — the same check the
 * freshness poll makes — rather than taking the other tab's word for which
 * version is newer.
 */
export function usePresence({
  owner,
  repo,
  path,
  state,
  sha,
  login,
  enabled,
  onVersionNews,
}: {
  owner: string;
  repo: string;
  path: string;
  state: PresenceState;
  sha: string | null;
  /** The signed-in GitHub login; nobody is "other" without it. */
  login: string | null;
  enabled: boolean;
  onVersionNews: () => void;
}): {
  collaborators: Collaborator[];
  /**
   * Another tab is editing this note — anybody's, this person's own other
   * tabs included, which `collaborators` leaves out. What live co-editing
   * (components/use-collab.ts) asks before a reader joins the room.
   */
  editedElsewhere: boolean;
} {
  const [entries, setEntries] = useState<PresenceEntry[]>([]);
  // Server clock at the last answer, against which entries are aged on the
  // client: the two clocks need not agree, and an entry's `at` is the server's.
  const [serverNow, setServerNow] = useState(0);

  const [client] = useState(randomClientId);

  // Everything the timer reads, through a ref so the interval binds once per
  // note rather than once per keystroke.
  const live = useRef({ owner, repo, path, state, sha, enabled, onVersionNews });
  useEffect(() => {
    live.current = { owner, repo, path, state, sha, enabled, onVersionNews };
  });

  // Versions already asked about on this note, so a colleague who is merely
  // behind costs one check rather than one per heartbeat.
  const askedRef = useRef(new Set<string>());
  useEffect(() => {
    askedRef.current = new Set();
  }, [path]);

  const inFlight = useRef(false);

  useEffect(() => {
    if (!enabled) return;
    let stopped = false;

    async function send(leave = false) {
      const cur = live.current;
      if (!leave && (inFlight.current || document.visibilityState === "hidden")) return;
      inFlight.current = !leave;
      try {
        const res = await fetch("/api/workspace/presence", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            owner: cur.owner,
            repo: cur.repo,
            client,
            path: cur.path,
            state: cur.state,
            sha: cur.sha,
            ...(leave ? { leave: true } : {}),
          }),
          keepalive: leave,
          cache: "no-store",
        });
        if (leave || stopped || !res.ok) return;
        const data = (await res.json()) as { others?: PresenceEntry[]; now?: number };
        const others = Array.isArray(data.others) ? data.others : [];
        const now = typeof data.now === "number" ? data.now : Date.now();
        setEntries(others);
        setServerNow(now);
        const news = needsRecheck(others, cur.path, { client, sha: cur.sha }, askedRef.current);
        if (news.length > 0) {
          for (const s of news) askedRef.current.add(s);
          cur.onVersionNews();
        }
      } catch {
        // Advisory: a missed heartbeat only means the row is a little stale.
      } finally {
        if (!leave) inFlight.current = false;
      }
    }

    void send();
    const timer = window.setInterval(() => void send(), HEARTBEAT_MS);
    function onVisibility() {
      if (document.visibilityState === "hidden") void send(true);
      else void send();
    }
    function onPageHide() {
      void send(true);
    }
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("pagehide", onPageHide);
    return () => {
      stopped = true;
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("pagehide", onPageHide);
      // Leaving this note (or the page): say so, so the row empties now rather
      // than after the report goes stale.
      void send(true);
      setEntries([]);
    };
    // A new note is a new presence; mode and version changes are sent below
    // without tearing the timer down.
  }, [enabled, owner, repo, path, client]);

  // Reading ↔ editing and a new version are news to the others at once.
  const firstRef = useRef(true);
  useEffect(() => {
    if (firstRef.current) {
      firstRef.current = false;
      return;
    }
    if (!live.current.enabled || document.visibilityState === "hidden") return;
    const cur = live.current;
    void fetch("/api/workspace/presence", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        owner: cur.owner,
        repo: cur.repo,
        client,
        path: cur.path,
        state: cur.state,
        sha: cur.sha,
      }),
      cache: "no-store",
    })
      .then(async (res) => {
        if (!res.ok) return;
        const data = (await res.json()) as { others?: PresenceEntry[]; now?: number };
        if (Array.isArray(data.others)) setEntries(data.others);
        if (typeof data.now === "number") setServerNow(data.now);
      })
      .catch(() => {});
  }, [state, sha, client]);

  const collaborators = useMemo(() => {
    if (!enabled || !login) return [];
    const fresh = serverNow ? freshEntries(entries, serverNow) : entries;
    return collaboratorsOn(fresh, path, { login });
  }, [enabled, login, entries, serverNow, path]);

  const editedElsewhere = useMemo(() => {
    if (!enabled || !login) return false;
    const fresh = serverNow ? freshEntries(entries, serverNow) : entries;
    return fresh.some((e) => e.path === path && e.state === "editing");
  }, [enabled, login, entries, serverNow, path]);

  return { collaborators, editedElsewhere };
}

function randomClientId(): string {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) {
    return crypto.randomUUID().replace(/-/g, "");
  }
  return Math.random().toString(36).slice(2) + Date.now().toString(36);
}
