"use client";

import { useEffect, useState } from "react";

import { onPaneWake, paneAwake } from "@/lib/workspace/pane-window";

/**
 * False in a note opened out of sight (components/note-panes.tsx), until it is
 * shown. Nobody is reading it, so it is not "viewed", is nobody's presence and
 * asks the remote nothing.
 */
export function usePaneAwake(): boolean {
  const [awake, setAwake] = useState(paneAwake);
  useEffect(() => onPaneWake(() => setAwake(true)), []);
  return awake;
}
