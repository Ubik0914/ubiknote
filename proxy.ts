import { getToken, type JWT } from "next-auth/jwt";
import { NextResponse } from "next/server";

import { auth } from "@/auth";
import { getAuthSecrets } from "@/lib/auth/secrets";

/**
 * Run Auth.js on every authenticated request so the GitHub access token is
 * refreshed before it expires and the rotated session cookie is persisted to
 * the browser (VAULT-010).
 *
 * Auth.js re-encodes the (refreshed) JWT into the session cookie on every
 * session read, but only a proxy/route wrapper actually writes that Set-Cookie
 * to the response — a bare `auth()` call in a page or route handler discards
 * it. This proxy is therefore what makes refresh-token rotation durable.
 *
 * It only refreshes/forwards the session; it does NOT gate access. Each page
 * and route still performs its own auth check and redirect/401, so a matcher
 * change here can never silently expose a protected route.
 *
 * If the access token has definitively expired (refresh failed AND expiresAt is
 * past), the proxy redirects page requests to /login and returns 401 for API
 * requests, prompting the user to re-authenticate. The dead session itself is
 * torn down in the `jwt` callback (it returns null once the session is
 * unrecoverable), so Auth.js clears the session cookie on this same response —
 * the user is logged out, not left holding a dead cookie.
 *
 * Renamed from the deprecated `middleware` convention to `proxy` (runs on the
 * Node.js runtime), per Next.js.
 */
export const proxy = auth(async (req) => {
  const secrets = getAuthSecrets();
  if (secrets.length === 0) return;

  // Read the JWT from the request cookie (before any refresh Auth.js may have
  // applied this cycle) to detect a definitively expired session.
  let jwt: JWT | null = null;
  for (const secureCookie of [true, false]) {
    jwt = await getToken({
      req: { headers: req.headers },
      secret: secrets,
      secureCookie,
    });
    if (jwt) break;
  }

  if (
    jwt?.error === "RefreshAccessTokenError" &&
    typeof jwt.expiresAt === "number" &&
    Date.now() > jwt.expiresAt * 1000
  ) {
    // API calls from client-side code need a JSON 401 (not a redirect) so that
    // the fetch caller can detect the expiry and reload the page itself.
    if (req.nextUrl.pathname.startsWith("/api/")) {
      return NextResponse.json(
        { error: "Session expired. Please sign in again." },
        { status: 401 },
      );
    }
    // Workspace screens don't bounce the user out to the landing page or the
    // repository list on expiry. Let the request through so the page renders an
    // in-place re-login prompt (WorkspaceRelogin) on the same URL, and the user is
    // handed straight back here after signing in. The dead session cookie is
    // still cleared by the `jwt` callback on this response.
    if (req.nextUrl.pathname.startsWith("/workspace/")) {
      return;
    }
    const loginUrl = new URL("/login", req.url);
    loginUrl.searchParams.set("reason", "session_expired");
    // Remember the page being requested so the user is handed back to it after
    // re-authenticating, rather than dropped on the generic workspace list.
    loginUrl.searchParams.set(
      "callbackUrl",
      req.nextUrl.pathname + req.nextUrl.search,
    );
    return NextResponse.redirect(loginUrl);
  }
});

export const config = {
  // Limit to the routes that consume the GitHub access token. Auth endpoints,
  // static assets and image optimization are excluded by omission.
  //
  // `/oauth/:path*` is here for the same reason `/workspace/:path*` is: the
  // consent screen reads the session's GitHub token (to list the user's
  // workspaces) and seals it into an authorization code, and only this proxy
  // refreshes an expiring token and persists the rotated cookie — a bare
  // `auth()` in a page discards the Set-Cookie, and `getSessionJwt()` reads
  // the request cookie as-is without refreshing it. Without this the consent
  // screen was the one place that could hand GitHub a stale token, which it
  // then reported as "GitHub didn't answer".
  //
  // The token endpoint and the registration endpoint sit under the same
  // prefix but carry no session cookie (they're called by the MCP client, not
  // a browser), so the proxy sees no JWT and passes them straight through.
  matcher: ["/workspaces", "/workspace/:path*", "/oauth/:path*", "/api/github/:path*"],
};
