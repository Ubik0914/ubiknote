// Which plugins are enabled on this device, and for which exact files.
//
// Kept in this browser, not in the workspace: a plugin arrives in a commit
// that anyone with write access can make, so "this runs here" is decided by
// the person whose screen it runs on. What is stored is the fingerprint of the
// files they enabled (lib/plugins/plugin.ts), so a later commit that changes
// them is not run until it is enabled again.

import { storageKey } from "@/lib/branding";

function key(owner: string, repo: string): string {
  return storageKey(`plugins:${owner}/${repo}`);
}

export function readConsent(owner: string, repo: string): Record<string, string> {
  try {
    const raw = localStorage.getItem(key(owner, repo));
    const parsed: unknown = raw ? JSON.parse(raw) : {};
    if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) return {};
    const out: Record<string, string> = {};
    for (const [id, fp] of Object.entries(parsed)) if (typeof fp === "string") out[id] = fp;
    return out;
  } catch {
    return {};
  }
}

/** Enable `id` for these files (`fingerprint`), or disable it with `null`. */
export function writeConsent(
  owner: string,
  repo: string,
  id: string,
  fingerprint: string | null,
): Record<string, string> {
  const next = { ...readConsent(owner, repo) };
  if (fingerprint) next[id] = fingerprint;
  else delete next[id];
  try {
    localStorage.setItem(key(owner, repo), JSON.stringify(next));
  } catch {
    // Storage refused (private mode, quota): the choice lasts for this page.
  }
  return next;
}
