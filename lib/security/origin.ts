import "server-only";

/**
 * CSRF mitigation for state-changing API routes (VAULT-003 attack surface).
 *
 * The session cookie is SameSite=Lax, so cross-site `fetch` already cannot
 * carry it — but defense in depth matters here because a successful forged
 * request commits to the user's GitHub repos. We therefore also require the
 * browser-provided `Sec-Fetch-Site` / `Origin` headers to prove the request
 * came from our own pages.
 */
export function isSameOriginRequest(request: Request): boolean {
  // Modern browsers always send Sec-Fetch-Site on fetch/XHR.
  const site = request.headers.get("sec-fetch-site");
  if (site && site !== "same-origin" && site !== "none") {
    return false;
  }

  // Fall back to comparing Origin against the host the request was served on.
  const origin = request.headers.get("origin");
  if (origin) {
    const host =
      request.headers.get("x-forwarded-host") ?? request.headers.get("host");
    try {
      if (new URL(origin).host !== host) return false;
    } catch {
      return false;
    }
  }

  return true;
}

/**
 * Guard for side-effectful GET *navigation* endpoints (e.g. the sign-out
 * route): allows same-origin requests and top-level document navigations,
 * and rejects cross-site subresource loads — the drive-by
 * `<img src=".../api/auth/signout-expired">` vector. Cross-site document
 * navigations stay allowed because legitimate flows can enter the app
 * cross-site (external link → expired session → redirect chain); a visible
 * navigation that signs the user out is the residual risk every logout link
 * carries.
 */
export function isAllowedNavigationRequest(request: Request): boolean {
  return (
    isSameOriginRequest(request) ||
    request.headers.get("sec-fetch-dest") === "document"
  );
}

/** 403 response used when the same-origin check fails. */
export function crossOriginResponse(): Response {
  return Response.json(
    { error: "Cross-origin write requests are not allowed" },
    { status: 403 },
  );
}
