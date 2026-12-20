"use client";

import { usePathname } from "next/navigation";

import { HomeScreenSkeleton } from "@/components/home/home-screen";
import { NoteSkeleton } from "@/components/skeletons";

/**
 * Shown inside the workspace shell while a route below it loads.
 *
 * A client component, and route-aware, for one reason: this boundary sits above
 * every page in the workspace, so it catches the suspense of a segment whose own
 * `loading.tsx` has not mounted yet. A single note-shaped placeholder therefore
 * flashed over the notes board on the way in — a title bar and paragraph lines
 * where a grid of cards was about to be, which is three different layouts
 * inside half a second and reads as the screen flickering.
 *
 * The outer frame and the inner content are separate questions, so they are
 * asked separately: this picks the placeholder that matches where we are going,
 * and the board's own loading.tsx covers the case where this one is bypassed.
 */
export default function WorkspaceLoading() {
  const pathname = usePathname();
  if (pathname.endsWith("/notes")) return <HomeScreenSkeleton />;
  return (
    <main className="flex min-h-0 flex-1 flex-col overflow-hidden">
      <NoteSkeleton />
    </main>
  );
}
