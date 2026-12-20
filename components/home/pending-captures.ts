"use client";

// Notes captured from the home whose write has not been confirmed yet.
//
// Saving a capture empties the panel at once and puts the note where it will
// be — the inbox, the counts — before the write has come back (the home
// merges these into its notes; components/home/home-screen.tsx). A write that
// fails takes its note out again and gives the panel its text back
// (quick-capture.tsx). A confirmed one stays listed until the workspace's own
// notes carry it, so the row does not blink out between the write landing and
// the index catching up.

import { useSyncExternalStore } from "react";

export type PendingCapture = {
  id: number;
  workspace: string;
  path: string;
  content: string;
  confirmedAt: number | null;
};

/** A confirmed capture the notes have still not picked up is dropped after this. */
const CONFIRMED_TTL_MS = 5 * 60_000;

let pending: readonly PendingCapture[] = [];
let nextId = 1;
const listeners = new Set<() => void>();

function set(next: readonly PendingCapture[]): void {
  pending = next;
  for (const l of listeners) l();
}

const workspaceKey = (owner: string, repo: string) => `${owner}/${repo}`;

export function addPendingCapture(owner: string, repo: string, path: string, content: string): number {
  const id = nextId++;
  const now = Date.now();
  set([
    ...pending.filter((p) => p.confirmedAt === null || now - p.confirmedAt < CONFIRMED_TTL_MS),
    { id, workspace: workspaceKey(owner, repo), path, content, confirmedAt: null },
  ]);
  return id;
}

/** The name was taken and the write moved on to the next one. */
export function movePendingCapture(id: number, path: string): void {
  set(pending.map((p) => (p.id === id ? { ...p, path } : p)));
}

export function confirmPendingCapture(id: number): void {
  set(pending.map((p) => (p.id === id ? { ...p, confirmedAt: Date.now() } : p)));
}

export function removePendingCapture(id: number): void {
  set(pending.filter((p) => p.id !== id));
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

const EMPTY: readonly PendingCapture[] = [];

/** This workspace's captures still on their way (or confirmed but not yet listed). */
export function usePendingCaptures(owner: string, repo: string): readonly PendingCapture[] {
  const all = useSyncExternalStore(subscribe, () => pending, () => EMPTY);
  const key = workspaceKey(owner, repo);
  return all.some((p) => p.workspace === key) ? all.filter((p) => p.workspace === key) : EMPTY;
}
