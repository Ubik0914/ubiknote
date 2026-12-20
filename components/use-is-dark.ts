"use client";

import { useSyncExternalStore } from "react";

// Subscribe to the `dark` class on <html> so content that has to be drawn in
// the current scheme re-renders when the user toggles the theme (useWorkspaceTheme
// flips that class, from several places, which is why this watches the DOM
// rather than taking a prop). useSyncExternalStore keeps it render-time state —
// no setState-in-effect — with a server snapshot of `false` for SSR.
function subscribeTheme(onChange: () => void): () => void {
  if (typeof document === "undefined") return () => {};
  const observer = new MutationObserver(onChange);
  observer.observe(document.documentElement, {
    attributes: true,
    attributeFilter: ["class"],
  });
  return () => observer.disconnect();
}

export function useIsDark(): boolean {
  return useSyncExternalStore(
    subscribeTheme,
    () => document.documentElement.classList.contains("dark"),
    () => false,
  );
}
