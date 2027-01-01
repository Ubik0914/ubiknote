"use client";

import { useEffect, useRef } from "react";

/**
 * How often the open note's version is checked while the tab is in front.
 *
 * One request per interval per open note, and nothing while the tab is hidden.
 * 60s rather than something tighter because the thing being caught is a person
 * or an agent writing to the note from elsewhere, which is minutes-scale: a
 * 10s poll would be six times the traffic to learn the same fact six times
 * sooner than anyone needs it.
 */
export const POLL_EVERY_MS = 60_000;

/**
 * Watch the open note for writes that happened somewhere else.
 *
 * `useRefreshOnFocus` covers the tab that was left and came back. It cannot
 * cover the tab nobody left: a note open in the foreground, being read or
 * typed into, while another device or an MCP connector writes to the same
 * path. Nothing in the app asked the remote anything in that situation, so the
 * note sat showing a version that no longer existed and said nothing about it.
 *
 * This asks, on a timer, and only for the one path that is open. What it does
 * with the answer is deliberately nothing of its own: it calls `onMoved`, the
 * shell runs the same soft refresh every other trigger runs, and the arriving
 * props go through `reconcileBase` like any other news about the remote
 * (lib/workspace/note-base.ts). So a clean buffer silently comes forward, and
 * only a buffer with unsaved edits — the one case where the new version cannot
 * just be taken — is left for the reader to decide about.
 *
 * Guards, each because a poll is not free:
 *  - hidden tabs do not poll at all, so a pinned background tab costs nothing;
 *  - `enabled` false switches it off entirely (the local workspace has no
 *    remote to ask, and a read-only viewer has no buffer to protect);
 *  - offline does nothing, the same reasoning as the focus hook;
 *  - one request at a time — a slow answer delays the next check rather than
 *    stacking another on top of it;
 *  - `paused` holds it off while a save is in flight, because the version
 *    about to land is one we are creating ourselves, and reporting our own
 *    write back to us as somebody else's change is worse than saying nothing.
 *
 * `readVersion` resolves to the note's current blob SHA, or null when it
 * cannot be determined. A failed or indeterminate read is not news: whatever
 * is on screen stays, and the next tick asks again.
 */
export function useNoteFreshness({
  readVersion,
  currentVersion,
  onMoved,
  enabled = true,
  paused = false,
  atOnce = false,
  everyMs = POLL_EVERY_MS,
}: {
  /** Ask the remote what version of the open note it holds. */
  readVersion: () => Promise<string | null>;
  /** The version the buffer is based on. Null while unknown. */
  currentVersion: string | null;
  /** The remote holds a different version than the buffer is based on. */
  onMoved: () => void;
  enabled?: boolean;
  paused?: boolean;
  /** Ask as soon as it is enabled: what is on screen was read a while ago. */
  atOnce?: boolean;
  everyMs?: number;
}) {
  // Through refs so the interval binds once. These change on most renders —
  // `currentVersion` every time a save lands, the callbacks on every render —
  // and re-arming the timer on each would mean a note being typed into never
  // reaches a tick.
  const readRef = useRef(readVersion);
  const currentRef = useRef(currentVersion);
  const movedRef = useRef(onMoved);
  const pausedRef = useRef(paused);
  useEffect(() => {
    readRef.current = readVersion;
    currentRef.current = currentVersion;
    movedRef.current = onMoved;
    pausedRef.current = paused;
  });

  useEffect(() => {
    if (!enabled || typeof document === "undefined") return;

    let inFlight = false;
    let stopped = false;

    const tick = async () => {
      if (stopped || inFlight) return;
      if (document.hidden) return;
      if (pausedRef.current) return;
      if (typeof navigator !== "undefined" && navigator.onLine === false) return;
      const known = currentRef.current;
      // Without a version to compare against, every answer looks like a
      // change. Saying nothing is the only honest option.
      if (!known) return;

      inFlight = true;
      try {
        const remote = await readRef.current();
        if (stopped || !remote) return;
        // Re-read the base rather than trusting `known`: a save may have
        // landed while this request was out, and that save's version is not
        // somebody else's change.
        if (remote !== currentRef.current) movedRef.current();
      } catch {
        // Couldn't ask. Nothing is known, so nothing is reported.
      } finally {
        inFlight = false;
      }
    };

    if (atOnce) void tick();
    const timer = setInterval(() => void tick(), everyMs);
    // A tab that comes back into view has usually been away longer than the
    // interval; `useRefreshOnFocus` handles the real returns, so this only
    // avoids waiting out a whole fresh interval after a glance away.
    const onVisible = () => {
      if (!document.hidden) void tick();
    };
    document.addEventListener("visibilitychange", onVisible);

    return () => {
      stopped = true;
      clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [enabled, everyMs, atOnce]);
}
