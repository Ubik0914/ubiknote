"use client";

import Link from "next/link";
import { useLinkStatus } from "next/link";
import { useEffect, useRef, useState } from "react";

import { SpinnerIcon } from "@/components/note-view-icons";

/**
 * The buttons on the MCP consent screen (app/oauth/authorize/page.tsx).
 *
 * The screen is a server component posting an ordinary form to a route
 * handler, so nothing about the press was visible: Allow talks to GitHub to
 * check the workspace, seals a code and only then redirects, and until that
 * came back the button looked exactly as it had before it was pressed. On a
 * phone, on mobile data, that is several seconds of a screen that appears to
 * have ignored you — and the obvious response is to press it again, which is
 * a second authorization code for a flow that wanted one.
 *
 * So the press is acknowledged at the moment it happens, and the only way to
 * press again is to reload the page.
 *
 * They stay ordinary submit buttons, and they are never given the `disabled`
 * attribute. A disabled control is not a successful control, so disabling
 * Allow on press would drop the very `decision=allow` the route reads and the
 * server would take it for a refusal. `aria-disabled` and `pointer-events-none`
 * say the same thing to a reader and to a screen reader without touching what
 * is sent, and the browser goes on doing exactly what it was already doing —
 * this only decorates it.
 *
 * Escape leaves, and leaving means Deny. This screen is reached mid-flow from
 * somewhere else — a client is sitting there waiting for an answer — so the
 * way out cannot be closing the tab: that strands the client with no answer at
 * all, which it can only resolve by timing out. Escape presses the Deny button
 * for real, so the client is told `access_denied` and can say so, which is the
 * difference between changing your mind and the app hanging.
 */
export function ConsentButtons({
  allowLabel,
  allowPendingLabel,
  denyLabel,
}: {
  allowLabel: string;
  allowPendingLabel: string;
  denyLabel: string;
}) {
  const [pressed, setPressed] = useState<"allow" | "deny" | null>(null);
  const denyRef = useRef<HTMLButtonElement | null>(null);

  // On the document rather than on a button: the point is that it works
  // wherever the caret happens to be, including the workspace list, which is
  // where it is after picking one.
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key !== "Escape" || e.defaultPrevented) return;
      e.preventDefault();
      // Through the button, not around it, so this is the same press with the
      // same guard, the same acknowledgement and the same `decision=deny`.
      denyRef.current?.click();
    }
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);

  // A second press while the first is in flight is a second authorization
  // code, so it is refused rather than merely discouraged.
  const press = (decision: "allow" | "deny") => (e: React.MouseEvent) => {
    if (pressed) {
      e.preventDefault();
      return;
    }
    setPressed(decision);
  };

  const quiet = (mine: "allow" | "deny") =>
    pressed !== null && pressed !== mine ? " opacity-50" : "";
  const locked = pressed !== null ? " pointer-events-none" : "";

  return (
    <div className="flex gap-2">
      <button
        type="submit"
        name="decision"
        value="allow"
        onClick={press("allow")}
        aria-disabled={pressed !== null}
        aria-busy={pressed === "allow"}
        className={`flex flex-1 items-center justify-center gap-2 rounded-md bg-zinc-900 px-3 py-2 text-sm font-medium text-on-inverse transition-[transform,background-color,opacity] duration-100 hover:bg-zinc-700 active:scale-[0.98] dark:bg-zinc-100 dark:hover:bg-zinc-300${quiet("allow")}${locked}`}
      >
        {pressed === "allow" && <SpinnerIcon />}
        {pressed === "allow" ? allowPendingLabel : allowLabel}
      </button>
      <button
        ref={denyRef}
        type="submit"
        name="decision"
        value="deny"
        onClick={press("deny")}
        aria-disabled={pressed !== null}
        aria-busy={pressed === "deny"}
        className={`flex items-center justify-center gap-2 rounded-md border border-line px-3 py-2 text-sm font-medium text-ink-soft transition-[transform,background-color,opacity] duration-100 hover:bg-fill active:scale-[0.98]${quiet("deny")}${locked}`}
      >
        {pressed === "deny" && <SpinnerIcon />}
        {denyLabel}
        {/* The way out, said out loud. A key that works but is never mentioned
            is a key nobody presses. */}
        <kbd className="hidden rounded border border-line-strong px-1 py-0.5 text-[10px] font-normal text-ink-muted sm:inline">
          esc
        </kbd>
      </button>
    </div>
  );
}

/**
 * The same acknowledgement for the sign-in link this screen shows when there
 * is no session yet — a navigation rather than a form, so `useLinkStatus` is
 * what knows it is in flight. `prefetch={false}` because /login is a sign-in
 * page reached once: prefetching it would be the wasted request, and the hook
 * has nothing to report on a navigation that was already prepared.
 */
export function SignInButton({ href, label }: { href: string; label: string }) {
  return (
    <Link
      href={href}
      prefetch={false}
      className="flex items-center justify-center gap-2 rounded-md bg-zinc-900 px-3 py-2 text-center text-sm font-medium text-on-inverse transition-[transform,background-color] duration-100 hover:bg-zinc-700 active:scale-[0.98] dark:bg-zinc-100 dark:hover:bg-zinc-300"
    >
      <SignInPending />
      {label}
    </Link>
  );
}

function SignInPending() {
  const { pending } = useLinkStatus();
  return pending ? <SpinnerIcon /> : null;
}
