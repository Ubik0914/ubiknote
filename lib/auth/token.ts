import "server-only";

import { getToken, type JWT } from "next-auth/jwt";
import { headers } from "next/headers";

import { getAuthSecrets } from "./secrets";

/**
 * Reads the decrypted Auth.js session JWT for the current request.
 *
 * This MUST only run on the server. It decodes the session cookie directly
 * (via `getToken`) instead of going through the session object, so the token
 * is never serialized into anything sent to the browser.
 */
export async function getSessionJwt(): Promise<JWT | null> {
  // Without a secret, getToken() throws MissingSecret when a session cookie
  // is present (e.g. a stale cookie from a previous deployment), producing an
  // unhandled exception in every route handler instead of a clean "no token"
  // result. Bail out early so callers receive null and can redirect/401
  // gracefully. Multiple secrets support AUTH_SECRET rotation (VAULT-008).
  const secrets = getAuthSecrets();
  if (secrets.length === 0) return null;

  const requestHeaders = await headers();

  // Auth.js decides the `__Secure-` cookie prefix from the request URL scheme,
  // not from NODE_ENV. Deriving it independently here risks reading the wrong
  // cookie name (returning null for a perfectly valid session), which in turn
  // caused an infinite /workspaces <-> /login redirect loop. Try both prefixes and
  // use whichever one matches the cookie Auth.js actually set.
  for (const secureCookie of [true, false]) {
    const token = await getToken({
      req: { headers: requestHeaders },
      secret: secrets,
      secureCookie,
    });
    if (token?.accessToken) {
      // Treat a definitively expired session as missing: refresh failed and
      // the access token is past its expiry, so any GitHub call would 401.
      if (
        token.error === "RefreshAccessTokenError" &&
        typeof token.expiresAt === "number" &&
        Date.now() > token.expiresAt * 1000
      ) {
        return null;
      }
      return token;
    }
  }

  return null;
}

/** GitHub access token from the encrypted session JWT, or null. */
export async function getGithubAccessToken(): Promise<string | null> {
  const token = await getSessionJwt();
  return token?.accessToken ?? null;
}
