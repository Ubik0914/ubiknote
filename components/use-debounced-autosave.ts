"use client";

import { useEffect, useRef } from "react";

// Debounced-autosave timer machinery, extracted from note-view.tsx (#168). The
// hook owns the two timers and the in-flight guard; the caller keeps
// the actual commit (`fire`) and the autosave status state. Whether an
// autosave should be scheduled at all is a pure decision — see `shouldAutosave`
// in note-view-helpers.ts — which the caller folds into `enabled`.

type Options = {
  /**
   * The current buffer. Changing it reschedules the debounce, so each
   * keystroke pushes the pending save back by `delayMs`.
   */
  content: string;
  /** Result of `shouldAutosave(...)`: skip scheduling entirely when false. */
  enabled: boolean;
  /**
   * Whether a commit is in flight. The debounced fire bails while true (a
   * commit is already saving) and the effect re-runs when it flips back to
   * false, so a save deferred during an in-flight commit still lands.
   */
  saving: boolean;
  /** Debounce delay in ms. */
  delayMs?: number;
  /** Runs after the debounce settles (the actual `commitSave(..., autosave)`). */
  fire: () => void;
};

export type DebouncedAutosave = {
  /**
   * Schedule a one-shot callback on the *status-reset* timer (e.g. flip the
   * header from "Saved" back to "idle" a couple seconds after a successful
   * autosave). Replaces any pending reset; cleared on unmount with the
   * debounce timer.
   */
  resetStatusAfter: (cb: () => void, ms: number) => void;
};

export function useDebouncedAutosave({
  content,
  enabled,
  saving,
  delayMs = 1500,
  fire,
}: Options): DebouncedAutosave {
  // `fire`/`saving` change every render; route them through refs so the
  // scheduling effect doesn't need them in its dependency list (it keys off
  // `content` so a keystroke reschedules, and `saving` so a deferred save
  // fires once the in-flight commit settles). Updated in an effect (not during
  // render) — the debounced callback only reads them asynchronously, long
  // after effects have flushed.
  const fireRef = useRef(fire);
  const savingRef = useRef(saving);
  useEffect(() => {
    fireRef.current = fire;
    savingRef.current = saving;
  });

  const debounceTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const resetTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Clear both timers on unmount.
  useEffect(
    () => () => {
      if (debounceTimer.current) clearTimeout(debounceTimer.current);
      if (resetTimer.current) clearTimeout(resetTimer.current);
    },
    [],
  );

  useEffect(() => {
    if (!enabled) return;
    if (debounceTimer.current) clearTimeout(debounceTimer.current);
    debounceTimer.current = setTimeout(() => {
      // Offline is not a reason to wait. A save with no network is kept on
      // this device and sent on reconnect (lib/workspace/outbox.ts); skipping
      // it left the words in memory only, where a crashed or closed tab lost
      // them (#895).
      if (savingRef.current) return; // a commit is in flight; effect re-runs when it settles
      fireRef.current();
    }, delayMs);
    return () => {
      if (debounceTimer.current) clearTimeout(debounceTimer.current);
    };
  }, [content, enabled, saving, delayMs]);

  return {
    resetStatusAfter(cb, ms) {
      if (resetTimer.current) clearTimeout(resetTimer.current);
      resetTimer.current = setTimeout(cb, ms);
    },
  };
}
