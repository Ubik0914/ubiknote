"use client";

import {
  createContext,
  useContext,
  useState,
  type Dispatch,
  type ReactNode,
  type SetStateAction,
} from "react";

import { useSidebarSwipe } from "@/components/use-sidebar-swipe";

type DocsNav = { open: boolean; setOpen: Dispatch<SetStateAction<boolean>> };

const DocsNavContext = createContext<DocsNav | null>(null);

/** Shared mobile-sidebar state for the docs shell: the top-bar hamburger and
 *  the sidebar drawer read the same open flag. Mirrors the main app's sidebar —
 *  a left/right swipe across the shell toggles it, same as the workspace view. */
export function DocsNavProvider({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const { onTouchStart, onTouchEnd } = useSidebarSwipe(open, setOpen);
  return (
    <DocsNavContext.Provider value={{ open, setOpen }}>
      {/* display:contents keeps the flex layout intact while still sitting in
          the touch-event path so the swipe gesture works shell-wide. */}
      <div className="contents" onTouchStart={onTouchStart} onTouchEnd={onTouchEnd}>
        {children}
      </div>
    </DocsNavContext.Provider>
  );
}

export function useDocsNav(): DocsNav {
  const ctx = useContext(DocsNavContext);
  if (!ctx) throw new Error("useDocsNav must be used within DocsNavProvider");
  return ctx;
}
