"use client";

import Link from "next/link";
import type { ComponentProps } from "react";

import { clearLastWorkspace } from "@/lib/workspace/last-workspace";

/**
 * A Link to the repository list that treats leaving as an *explicit exit*: it
 * forgets the saved "last workspace" first, so the root route ("/") stops bouncing
 * the user straight back into the repository they just left. Drop-in for a
 * plain `next/link` — any `onClick` is still invoked after the clear.
 */
export function ExitWorkspaceLink({
  onClick,
  ...props
}: ComponentProps<typeof Link>) {
  return (
    <Link
      {...props}
      onClick={(e) => {
        clearLastWorkspace();
        onClick?.(e);
      }}
    />
  );
}
