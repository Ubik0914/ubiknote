"use client";

import { useEffect, useRef, useState } from "react";
import { useFormStatus } from "react-dom";

import { SpinnerIcon } from "@/components/note-view-icons";
import { usePaneAwake } from "@/components/use-pane-awake";
import { reloginAction } from "@/lib/auth/actions";
import { paneOf } from "@/lib/workspace/pane-window";

/**
 * Shown on the workspace screen when the session (or GitHub token) has lapsed.
 * Rather than bouncing the user out to the repository list and making them
 * click through, we keep them on the same URL and re-authenticate
 * automatically — GitHub returns them to exactly this page. The current path is
 * captured on the client and passed to the sign-in server action as the
 * post-login destination. A plain "log in again" button also triggers the same
 * sign-in, covering the case where the automatic redirect can't fire (e.g. JS
 * disabled, or it's blocked).
 */
export function WorkspaceRelogin() {
  const [callbackUrl, setCallbackUrl] = useState("/");
  const formRef = useRef<HTMLFormElement>(null);
  const autoSubmitted = useRef(false);
  const awake = usePaneAwake();

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- read the current location on mount to return here after sign-in
    setCallbackUrl(window.location.pathname + window.location.search);
    // GitHub's sign-in cannot be shown in a pane: the window does it.
    // Not for a note nobody has asked to see yet.
    if (paneOf() !== null) {
      if (awake) window.parent.location.reload();
      return;
    }
    if (autoSubmitted.current) return;
    autoSubmitted.current = true;
    // Fire on the next frame so the hidden input reflects the callbackUrl set
    // above before the form submits.
    requestAnimationFrame(() => formRef.current?.requestSubmit());
  }, [awake]);

  return (
    <main className="flex min-h-0 flex-1 flex-col items-center justify-center overflow-hidden p-8">
      <div className="flex w-full max-w-sm flex-col items-center gap-4 text-center">
        <h2 className="text-lg font-semibold text-ink-strong">
          Your session has expired
        </h2>
        <form ref={formRef} action={reloginAction} className="w-full">
          <input type="hidden" name="callbackUrl" value={callbackUrl} />
          <ReloginButton />
        </form>
      </div>
    </main>
  );
}

// The re-login form auto-submits on mount, so the button is disabled/spinning
// almost immediately — but the round-trip to the server action (then on to
// GitHub's OAuth redirect) isn't instant, and a static button left the wait
// looking inert. useFormStatus must run in a component nested inside the
// <form>, not the form's own owner, hence the split.
function ReloginButton() {
  const { pending } = useFormStatus();
  return (
    <button
      type="submit"
      disabled={pending}
      className="flex w-full items-center justify-center gap-2 rounded-md bg-inverse px-4 py-2 text-sm font-medium text-on-inverse hover:bg-inverse-hover disabled:opacity-70"
    >
      {pending ? <SpinnerIcon /> : <GithubMark />}
      {pending ? "Redirecting to sign in…" : "Sign in again"}
    </button>
  );
}

function GithubMark() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <path d="M12 .5C5.37.5 0 5.87 0 12.5c0 5.3 3.44 9.8 8.21 11.39.6.11.82-.26.82-.58 0-.29-.01-1.04-.02-2.05-3.34.73-4.04-1.61-4.04-1.61-.55-1.39-1.34-1.76-1.34-1.76-1.09-.75.08-.73.08-.73 1.21.09 1.84 1.24 1.84 1.24 1.07 1.83 2.81 1.3 3.5.99.11-.78.42-1.3.76-1.6-2.67-.3-5.47-1.34-5.47-5.95 0-1.31.47-2.39 1.24-3.23-.12-.3-.54-1.53.12-3.19 0 0 1.01-.32 3.3 1.23a11.5 11.5 0 0 1 6 0c2.29-1.55 3.3-1.23 3.3-1.23.66 1.66.24 2.89.12 3.19.77.84 1.24 1.92 1.24 3.23 0 4.62-2.81 5.64-5.49 5.94.43.37.81 1.1.81 2.22 0 1.6-.01 2.89-.01 3.29 0 .32.22.7.83.58A12.01 12.01 0 0 0 24 12.5C24 5.87 18.63.5 12 .5z" />
    </svg>
  );
}
