"use client";

import { useSyncExternalStore } from "react";

const INSTALLED = "(display-mode: standalone), (display-mode: window-controls-overlay)";
// A window wide enough for the sidebar beside the note, worked with a mouse.
const DESKTOP = "(min-width: 768px) and (hover: hover) and (pointer: fine)";

// Full screen reports itself as `fullscreen`, in the installed app and in a
// browser window alike. An installed window stays one, so having seen it once
// is enough.
let installed = false;

function subscribe(onChange: () => void): () => void {
  const queries = [INSTALLED, DESKTOP].map((q) => window.matchMedia(q));
  for (const q of queries) q.addEventListener("change", onChange);
  return () => {
    for (const q of queries) q.removeEventListener("change", onChange);
  };
}

function snapshot(): boolean {
  installed ||= window.matchMedia(INSTALLED).matches;
  return installed && window.matchMedia(DESKTOP).matches;
}

/** Whether this is the installed app on a desktop; false on the server. */
export function useInstalledDesktop(): boolean {
  return useSyncExternalStore(subscribe, snapshot, () => false);
}
