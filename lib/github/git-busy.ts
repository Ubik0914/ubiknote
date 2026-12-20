// GitHub's git storage (GitRPC) sometimes refuses a write for a moment, with
// a message such as "GitRPC::BadObjectState". It happens most right after the
// branch was moved, which an amending autosave does every few seconds while
// somebody types. Nothing is written when it answers this way, and the same
// request goes through a moment later, so the writes are sent again a few
// times before the error reaches the person saving.

/** True for a message from GitHub's git storage rather than about the request. */
export function isGitStorageBusy(message: string | null | undefined): boolean {
  return typeof message === "string" && /\bGitRPC::/.test(message);
}

/** How long to wait before each retry: about 2.7 s in all. */
export const GIT_BUSY_RETRY_MS = [300, 800, 1600] as const;

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

async function messageOf(res: Response): Promise<string | null> {
  try {
    const body = (await res.clone().json()) as { message?: unknown };
    return typeof body.message === "string" ? body.message : null;
  } catch {
    return null;
  }
}

/**
 * Sends a request with `send`, and again after each of `delays` while GitHub
 * answers that its git storage is busy. Any other answer — success, or an
 * error about the request itself — is returned at once, as is the last busy
 * answer when the retries run out.
 */
export async function fetchWhileGitBusy(
  send: () => Promise<Response>,
  delays: readonly number[] = GIT_BUSY_RETRY_MS,
  wait: (ms: number) => Promise<void> = sleep,
): Promise<Response> {
  let res = await send();
  for (const delay of delays) {
    if (res.ok || !isGitStorageBusy(await messageOf(res))) return res;
    await wait(delay);
    res = await send();
  }
  return res;
}
