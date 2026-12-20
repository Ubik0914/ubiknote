"use client";

// Announces the reminders written in this workspace's notes (#872): a day
// link followed by `⏰HH:MM` (lib/workspace/reminders.ts).
//
// It runs while the app is open, in a tab or as the installed app: a web app
// cannot wake itself at a set time, and a push server to do it for one would
// be a service this app does not run. A reminder that fell due while the app
// was closed is announced the next time it opens, if that is within half a
// day. Each is announced once per device.
//
// Off until a reminder has been written on this device (lib/workspace/
// reminder-consent.ts): looking for them reads every note.

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { emitToast } from "@/components/toast";
import { useWorkspaceNotes } from "@/components/use-workspace-notes";
import {
  markAnnounced,
  onRemindersEnabled,
  remindersEnabled,
  wasAnnounced,
} from "@/lib/workspace/reminder-consent";
import { remindersDue, type Reminder } from "@/lib/workspace/reminders";
import { noteHref } from "@/lib/workspace/workspace-ref";

const LOOK_AHEAD_MS = 24 * 60 * 60 * 1000;
const LOOK_BACK_MS = 12 * 60 * 60 * 1000;
/** How often the window is looked at again, so a reminder a day away is not missed. */
const RECHECK_MS = 60 * 60 * 1000;

function notify(r: Reminder, url: string) {
  if (typeof Notification === "undefined" || Notification.permission !== "granted") return;
  const title = r.text;
  const options = {
    body: `${r.path.replace(/\.md$/i, "")} · ${r.at.toLocaleString([], { dateStyle: "short", timeStyle: "short" })}`,
    tag: r.key,
    data: { url },
    icon: "/icon-192.png",
  };
  // Through the service worker where there is one: that is what shows a
  // notification from the installed app, and what lets a tap open the note
  // (public/sw.js). A plain Notification otherwise.
  const sw = typeof navigator !== "undefined" ? navigator.serviceWorker : undefined;
  if (sw?.controller) {
    void sw.ready.then((reg) => reg.showNotification(title, options)).catch(() => {});
    return;
  }
  try {
    const n = new Notification(title, options);
    n.onclick = () => {
      window.focus();
      window.location.assign(url);
    };
  } catch {
    // Some browsers only allow notifications from a service worker.
  }
}

export function ReminderScheduler({ owner, repo, gitRef }: { owner: string; repo: string; gitRef: string }) {
  const router = useRouter();
  const [enabled, setEnabled] = useState(false);
  const [tick, setTick] = useState(0);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- browser storage, read once on mount
    setEnabled(remindersEnabled());
    return onRemindersEnabled(() => setEnabled(true));
  }, []);

  const { notes } = useWorkspaceNotes(owner, repo, gitRef, undefined, { active: enabled });

  useEffect(() => {
    if (!enabled) return;
    const timer = window.setInterval(() => setTick((n) => n + 1), RECHECK_MS);
    return () => window.clearInterval(timer);
  }, [enabled]);

  useEffect(() => {
    if (!enabled || !notes) return;
    const now = Date.now();
    const due = remindersDue(notes, new Date(now - LOOK_BACK_MS), new Date(now + LOOK_AHEAD_MS));
    const timers: number[] = [];
    const announce = (r: Reminder) => {
      if (wasAnnounced(r.key)) return;
      markAnnounced(r.key);
      const href = `${noteHref(owner, repo, r.path)}?line=${r.line}`;
      emitToast("info", r.text, {
        duration: 30_000,
        action: { label: "開く", onClick: () => router.push(href) },
      });
      notify(r, href);
    };
    for (const r of due) {
      const wait = r.at.getTime() - now;
      if (wait <= 0) announce(r);
      else timers.push(window.setTimeout(() => announce(r), wait));
    }
    return () => timers.forEach((t) => window.clearTimeout(t));
  }, [enabled, notes, tick, owner, repo, router]);

  return null;
}
