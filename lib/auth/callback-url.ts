/**
 * Helpers for the "session expired mid-use" re-login flow.
 *
 * When a client request returns 401 the session has expired, so we bounce the
 * user through the sign-in flow again. We remember the page they were on as a
 * `callbackUrl` and hand them straight back to it once they finish signing in —
 * effectively reloading the screen they were working in, instead of dropping
 * them on the generic workspace list.
 */

/**
 * Validate a `callbackUrl` that may have come from a URL query string. Only
 * same-origin, absolute *paths* are allowed: it must start with a single "/"
 * and must not be protocol-relative ("//host") or a backslash trick ("/\\host")
 * — otherwise an attacker could craft a session-expired link that redirects to
 * an external site after login (open redirect). Control characters are refused
 * for the same reason: browsers drop tabs and newlines before they read a URL,
 * so "/<tab>/host" arrives as "//host".
 */
export function sanitizeCallbackUrl(
  raw: string | string[] | undefined | null,
): string | null {
  const value = Array.isArray(raw) ? raw[0] : raw;
  if (!value) return null;
  if (!value.startsWith("/")) return null;
  // Reject "//evil.com" and "/\evil.com".
  if (value.startsWith("//") || value.startsWith("/\\")) return null;
  if (/[\u0000-\u001f\u007f]/.test(value)) return null;
  return value;
}

/**
 * Client-only: recover from an expired session by reloading the current page
 * rather than bouncing the user out to the landing page or repository list.
 * Call this whenever an API request comes back 401.
 *
 * On reload the workspace layout re-runs `auth()`: if the session really is gone it
 * renders an in-place "sign in again" prompt on the same URL (see
 * `WorkspaceRelogin`), so the user re-authenticates and lands right back where they
 * were instead of losing their place.
 */
export function redirectToLoginExpired(): void {
  if (typeof window === "undefined") return;
  window.location.reload();
}

/**
 * Sign in again although a session cookie is still here: GitHub has rejected
 * its token, or a permission was granted after it was issued. /login alone
 * would send such a visitor straight back, so the session is ended first.
 *
 * Link to it with a plain `<a>`: next/link could prefetch it, and fetching it
 * signs the user out.
 */
export function expiredSignInHref(callbackUrl: string): string {
  return `/api/auth/signout-expired?callbackUrl=${encodeURIComponent(callbackUrl)}`;
}
