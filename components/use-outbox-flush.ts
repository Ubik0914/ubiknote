"use client";

import { useEffect, useRef } from "react";

import { emitToast } from "@/components/toast";
import { flushOutbox, type FlushReport } from "@/lib/workspace/outbox-flush";
import { baseName } from "@/lib/workspace/path";
import { storageKey } from "@/lib/branding";

/**
 * Where the offline reader leaves the report of a send it made just before
 * reloading into the real workspace, so that page can say it.
 */
export const FLUSHED_KEY = storageKey("flushed");

/** Says what a send came to. Nothing, when there was nothing to send. */
export function reportFlush(report: FlushReport): void {
  const { sent, copied } = report;
  if (sent.length === 1) {
    emitToast("success", `Sent "${baseName(sent[0])}" to GitHub — saved while you were offline`);
  } else if (sent.length > 1) {
    emitToast("success", `Sent ${sent.length} notes to GitHub — saved while you were offline`);
  }
  for (const { path, copyPath } of copied) {
    emitToast(
      "info",
      `"${baseName(path)}" changed on GitHub while you were offline. Your version was saved beside it as "${baseName(copyPath)}".`,
      { duration: 12000 },
    );
  }
  if (report.signedOut) {
    emitToast("error", "Sign in again to send the notes you saved while offline. They are kept on this device.");
  }
}

/**
 * Sends a GitHub workspace's offline edits (lib/workspace/outbox.ts) whenever
 * it is online: when the workspace opens, and each time the connection comes
 * back. `onSent` runs after anything was committed, so the page can read the
 * notes again.
 */
export function useOutboxFlush(
  owner: string,
  repo: string,
  enabled: boolean,
  onSent: (report: FlushReport) => void,
): void {
  const onSentRef = useRef(onSent);
  useEffect(() => {
    onSentRef.current = onSent;
  }, [onSent]);

  useEffect(() => {
    if (!enabled) return;
    let alive = true;
    // A send the offline reader made just before reloading into this page.
    // Said a tick later: this runs in the shell's first effects, before the
    // toast provider around it has started listening (a parent's effects run
    // after its children's).
    let handover: number | undefined;
    try {
      const raw = sessionStorage.getItem(FLUSHED_KEY);
      if (raw) {
        sessionStorage.removeItem(FLUSHED_KEY);
        const report = JSON.parse(raw) as FlushReport;
        handover = window.setTimeout(() => reportFlush(report), 0);
      }
    } catch {}
    const run = () => {
      if (!navigator.onLine) return;
      void flushOutbox(owner, repo).then((report) => {
        if (!alive) return;
        reportFlush(report);
        if (report.sent.length || report.copied.length) onSentRef.current(report);
      });
    };
    run();
    window.addEventListener("online", run);
    return () => {
      alive = false;
      window.clearTimeout(handover);
      window.removeEventListener("online", run);
    };
  }, [owner, repo, enabled]);
}
