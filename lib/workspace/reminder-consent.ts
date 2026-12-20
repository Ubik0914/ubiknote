"use client";

// Whether this device announces reminders (#872), and the permission to.
//
// Off until a reminder is first written here: watching every note for `⏰`
// means reading the whole workspace, which a device that never set a
// reminder should not pay for. Writing one from the `@` menu turns it on and
// asks for notification permission — at that moment, because the browser
// only asks in answer to something the person just did.

import { storageKey } from "@/lib/branding";

const KEY = storageKey("reminders");
const EVENT = "wsd:reminders";

export function remindersEnabled(): boolean {
  try {
    return localStorage.getItem(KEY) === "on";
  } catch {
    return false;
  }
}

export function enableReminders(): void {
  try {
    localStorage.setItem(KEY, "on");
  } catch {
    // Storage refused: reminders work for this page only.
  }
  window.dispatchEvent(new Event(EVENT));
  if (typeof Notification !== "undefined" && Notification.permission === "default") {
    void Notification.requestPermission().catch(() => {});
  }
}

export function onRemindersEnabled(listener: () => void): () => void {
  window.addEventListener(EVENT, listener);
  return () => window.removeEventListener(EVENT, listener);
}

/** Reminders already announced on this device, so a reload does not repeat them. */
const FIRED = storageKey("reminders:fired");

export function wasAnnounced(key: string): boolean {
  try {
    return (JSON.parse(localStorage.getItem(FIRED) ?? "[]") as string[]).includes(key);
  } catch {
    return false;
  }
}

export function markAnnounced(key: string): void {
  try {
    const list = (JSON.parse(localStorage.getItem(FIRED) ?? "[]") as string[]).filter((k) => k !== key);
    list.push(key);
    // The last 200 is plenty: an announced reminder is in the past, and the
    // scheduler never looks back further than a day.
    localStorage.setItem(FIRED, JSON.stringify(list.slice(-200)));
  } catch {
    // Storage refused: at worst a reload announces it again.
  }
}
