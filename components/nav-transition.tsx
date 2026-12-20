"use client";

import { ViewTransition } from "react";

/**
 * The directional slide between a workspace page and the next one.
 *
 * It lives here, in one client component, so that every participating page can
 * wrap itself in exactly the same thing — which is the whole trick. The wrapper
 * used to sit in the workspace layout, and a layout persists across navigation:
 * enter and exit never fire there, so `document.startViewTransition` was never
 * called and the `wsd-nav-*` rules in globals.css had nothing to animate.
 * Next's own guide says as much — "Put the wrapper in each page.tsx, not the
 * layout" (node_modules/next/dist/docs/01-app/02-guides/view-transitions.md).
 *
 * Only a navigation tagged `nav-forward` or `nav-back` slides; everything else
 * — a browser back, a `router.refresh()`, a Suspense reveal — resolves to
 * `default: "none"` and changes instantly, which is what keeps a save from
 * looking like a page turn. The animations themselves are in globals.css, and
 * only below `md`: on a desktop the sidebar and the note sit side by side and
 * there is nothing to slide.
 */
export function NavTransition({ children }: { children: React.ReactNode }) {
  return (
    <ViewTransition
      enter={{
        "nav-forward": "wsd-nav-forward",
        "nav-back": "wsd-nav-back",
        default: "none",
      }}
      exit={{
        "nav-forward": "wsd-nav-forward",
        "nav-back": "wsd-nav-back",
        default: "none",
      }}
      default="none"
    >
      {children}
    </ViewTransition>
  );
}
