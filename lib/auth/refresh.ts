import "server-only";

import type { JWT } from "next-auth/jwt";
import { GITHUB_OAUTH_TOKEN_URL } from "@/lib/github/hosts";

/**
 * GitHub App user-to-server tokens expire (~8h) when the App has "Expire user
 * authorization tokens" enabled. Without refreshing, the session's stored token
 * silently dies after that window and every GitHub call starts returning 401
 * even though our own session cookie is still valid for 7 days (VAULT-010).
 *
 * Refresh tokens are single-use: every refresh returns a NEW refresh token and
 * invalidates the old one, so the rotated value MUST be persisted. Persistence
 * happens in `proxy.ts`, which runs `auth()` as proxy on every authenticated
 * request; Auth.js re-encodes the (refreshed) JWT into the session cookie on
 * each session read.
 */

/**
 * Refresh slightly BEFORE the access token actually expires. The proxy persists
 * the rotated token to the *response* cookie, so the new value only reaches the
 * browser on the next request. Refreshing early means the still-valid current
 * token keeps working for the request that triggers the refresh, making
 * rotation seamless for active users.
 */
const REFRESH_SKEW_SECONDS = 5 * 60;

/**
 * Whether the access token is due for a refresh. A token without `expiresAt`
 * never expires (the GitHub App has token expiration disabled), so there is
 * nothing to refresh.
 */
export function accessTokenNeedsRefresh(token: JWT): boolean {
  if (typeof token.expiresAt !== "number") return false;
  return Date.now() >= (token.expiresAt - REFRESH_SKEW_SECONDS) * 1000;
}

/**
 * Whether the session is definitively dead and can only be recovered by a fresh
 * sign-in: a refresh has already been attempted and failed, the access token is
 * past its real expiry, and the refresh token is itself gone or expired. When
 * the `jwt` callback returns `null` in this state, Auth.js drops the session
 * cookie — so an expired session actually logs the user out instead of leaving
 * a dead, undecryptable-credential cookie sitting in the browser for the rest
 * of the 7-day session window.
 *
 * Transient refresh failures deliberately do NOT qualify: while the refresh
 * token is still valid (a momentary network blip, or a racing single-use
 * refresh that lost), the token keeps its fields and surfaces a recoverable
 * 401 — clearing the session then would log active users out over a hiccup or
 * let a losing concurrent request clobber a good cookie (see
 * `refreshGithubAccessToken`).
 */
export function sessionIsUnrecoverable(token: JWT): boolean {
  if (token.error !== "RefreshAccessTokenError") return false;
  // No access-token expiry means the App never expires tokens — nothing to die.
  if (typeof token.expiresAt !== "number") return false;
  // Still within the access token's real lifetime: not expired yet.
  if (Date.now() <= token.expiresAt * 1000) return false;
  // The refresh token is the only path back to a live access token. It is
  // unrecoverable when absent, or past its own (~6 month) expiry.
  return (
    !token.refreshToken ||
    (typeof token.refreshTokenExpiresAt === "number" &&
      Date.now() > token.refreshTokenExpiresAt * 1000)
  );
}

type GithubRefreshResponse = {
  access_token?: string;
  expires_in?: number;
  refresh_token?: string;
  refresh_token_expires_in?: number;
  error?: string;
};

/**
 * Exchanges the stored GitHub refresh token for a fresh access token (and a
 * rotated refresh token), returning an updated JWT.
 *
 * On failure the original token fields are preserved and `error` is set rather
 * than cleared. This is deliberate (it matches the Auth.js refresh-rotation
 * guidance): clearing the token on a transient/racing failure would let a
 * losing concurrent request clobber a good session cookie with an empty one and
 * log the user out. A genuinely dead token instead surfaces as a GitHub 401,
 * which the API routes already translate into "please sign in again".
 */
export async function refreshGithubAccessToken(token: JWT): Promise<JWT> {
  const clientId = process.env.AUTH_GITHUB_ID;
  const clientSecret = process.env.AUTH_GITHUB_SECRET;
  if (!token.refreshToken || !clientId || !clientSecret) {
    return { ...token, error: "RefreshAccessTokenError" };
  }

  // The refresh token itself expires (~6 months). Once gone only a fresh
  // sign-in can recover, so don't bother calling GitHub.
  if (
    typeof token.refreshTokenExpiresAt === "number" &&
    Date.now() >= token.refreshTokenExpiresAt * 1000
  ) {
    return { ...token, error: "RefreshAccessTokenError" };
  }

  try {
    const res = await fetch(GITHUB_OAUTH_TOKEN_URL, {
      method: "POST",
      headers: {
        "Content-Type": "application/x-www-form-urlencoded",
        Accept: "application/json",
        "User-Agent": "axisnote",
      },
      body: new URLSearchParams({
        client_id: clientId,
        client_secret: clientSecret,
        grant_type: "refresh_token",
        refresh_token: token.refreshToken,
      }),
    });

    const data = (await res.json()) as GithubRefreshResponse;
    if (!res.ok || data.error || !data.access_token) {
      return { ...token, error: "RefreshAccessTokenError" };
    }

    const now = Math.floor(Date.now() / 1000);
    return {
      ...token,
      accessToken: data.access_token,
      expiresAt:
        typeof data.expires_in === "number" ? now + data.expires_in : undefined,
      // GitHub rotates the refresh token on every refresh; keep the new one.
      refreshToken: data.refresh_token ?? token.refreshToken,
      refreshTokenExpiresAt:
        typeof data.refresh_token_expires_in === "number"
          ? now + data.refresh_token_expires_in
          : token.refreshTokenExpiresAt,
      error: undefined,
    };
  } catch {
    // Network error: keep the existing token (still valid inside the skew
    // window) and let the next request retry the refresh.
    return { ...token, error: "RefreshAccessTokenError" };
  }
}
