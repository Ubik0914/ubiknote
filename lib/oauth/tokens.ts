import "server-only";

import { createHash, randomUUID } from "node:crypto";

import { open, seal } from "@/lib/auth/sealed";

/**
 * Every OAuth artifact this server hands out is a sealed payload rather than
 * a row in a table (lib/auth/sealed.ts): the value *is* the record. That is
 * what lets an MCP connector work on a deployment with no database — which is
 * every deployment of this app.
 *
 * The consequences are worth stating plainly, because they are the price of
 * having no store:
 *
 * - **Nothing can be revoked individually.** A sealed token stays good until
 *   it expires. What *does* revoke everything at once is the GitHub side:
 *   the token below is the user's GitHub App token, so revoking the App's
 *   authorization on GitHub (or signing out, which this app already revokes
 *   server-side) kills every connector token derived from it at the same
 *   moment. Rotating AUTH_SECRET invalidates them too.
 * - **Single-use authorization codes are enforced best-effort**, by
 *   lib/oauth/replay.ts rather than by a uniqueness constraint. See that file.
 *
 * Access tokens are deliberately short-lived so those two limits stay small.
 */

const CLIENT_PURPOSE = "oauth-client";
const CODE_PURPOSE = "oauth-code";
const ACCESS_PURPOSE = "oauth-access";
const REFRESH_PURPOSE = "oauth-refresh";

/** An authorization code is redeemed immediately by a client that just got
 * redirected; a minute is generous. OAuth 2.1 recommends ≤ 10 minutes. */
export const CODE_TTL_SECONDS = 60;
/** Short, because it cannot be revoked — see the note above. */
export const ACCESS_TTL_SECONDS = 60 * 60;
export const REFRESH_TTL_SECONDS = 60 * 60 * 24 * 30;

/** A client registered through Dynamic Client Registration (RFC 7591). The
 * `client_id` handed back is this payload, sealed — there is no client table
 * to look it up in, and no `client_secret` (public client + PKCE only). */
export type OAuthClient = {
  redirectUris: string[];
  name?: string;
  /** Issued-at, seconds. Registrations do not expire on their own. */
  iat: number;
};

/** The user + workspace an authorization is for. Carried through the code into
 * the tokens, so every later request knows who and what it may act on
 * without a lookup. */
export type Grant = {
  /** GitHub numeric user id. */
  sub: string;
  /** GitHub login, for the audit log. */
  login: string;
  /** The user's GitHub App token. Never leaves the server unsealed. */
  gh: string;
  /** GitHub refresh token, when the App expires user tokens. */
  ghr?: string;
  /** GitHub token expiry (epoch seconds), when it has one. */
  ghe?: number;
  /** GitHub *refresh* token expiry (epoch seconds), when it has one. Past it,
   * only a fresh sign-in recovers — there is no point calling GitHub. */
  ghre?: number;
  /** The one workspace this authorization covers, as "owner/repo". */
  workspace: string;
  /** GitHub's numeric id for that workspace, for the audit trail. */
  workspaceId: number;
  /**
   * Whether the person allowed this connection to change the workspace's
   * protocols (lib/mcp/protocols.ts), a separate choice on the consent
   * screen. Absent — every connection made before the choice existed — is no.
   */
  protocolWrite?: boolean;
};

export type AuthorizationCode = Grant & {
  /** Replay identifier — see lib/oauth/replay.ts. */
  jti: string;
  clientId: string;
  redirectUri: string;
  /** PKCE S256 challenge. `plain` is not accepted (OAuth 2.1). */
  challenge: string;
};

export type AccessGrant = Pick<Grant, "sub" | "login" | "gh" | "workspace" | "workspaceId" | "protocolWrite">;

export type RefreshGrant = Grant & { clientId: string };

export function sealClient(client: OAuthClient): string {
  return seal(client, CLIENT_PURPOSE);
}

export function openClient(clientId: string): OAuthClient | null {
  return open<OAuthClient>(clientId, CLIENT_PURPOSE);
}

export function sealCode(code: Omit<AuthorizationCode, "jti">): string {
  return seal({ ...code, jti: randomUUID() }, CODE_PURPOSE, CODE_TTL_SECONDS);
}

export function openCode(code: string): AuthorizationCode | null {
  return open<AuthorizationCode>(code, CODE_PURPOSE);
}

export function sealAccessToken(grant: AccessGrant, ttlSeconds = ACCESS_TTL_SECONDS): string {
  // Only the fields the MCP endpoint needs — notably not the GitHub *refresh*
  // token, which stays in the (longer-lived, less-often-sent) refresh token.
  const { sub, login, gh, workspace, workspaceId, protocolWrite } = grant;
  return seal({ sub, login, gh, workspace, workspaceId, protocolWrite: protocolWrite === true }, ACCESS_PURPOSE, ttlSeconds);
}

export function openAccessToken(token: string): AccessGrant | null {
  return migrate(open<AccessGrant>(token, ACCESS_PURPOSE));
}

export function sealRefreshToken(grant: RefreshGrant): string {
  return seal(grant, REFRESH_PURPOSE, REFRESH_TTL_SECONDS);
}

export function openRefreshToken(token: string): RefreshGrant | null {
  return migrate(open<RefreshGrant>(token, REFRESH_PURPOSE));
}

/**
 * These payloads are sealed into tokens that live in someone else's client for
 * up to 30 days, so the field names are a wire format, not just local
 * vocabulary. Tokens issued before "vault" became "workspace" carry the old
 * names; read them rather than making every connected client reconnect.
 * Nothing writes the old names any more, so this can go once the longest
 * refresh token (30 days) has expired.
 */
function migrate<T extends { workspace?: string; workspaceId?: number }>(
  grant: T | null,
): T | null {
  if (!grant) return null;
  const legacy = grant as T & { vault?: string; vaultId?: number };
  if (grant.workspace === undefined && typeof legacy.vault === "string") {
    return { ...grant, workspace: legacy.vault, workspaceId: legacy.vaultId ?? 0 };
  }
  return grant;
}

/**
 * How long an access token may live: the shorter of our own TTL and whatever
 * is left of the GitHub token inside it. Without this a token could claim an
 * hour of validity while the GitHub call it wraps starts failing halfway
 * through — the client would see opaque 401s instead of being told, clearly,
 * to refresh.
 */
export function accessTtlFor(grant: Grant, now = Date.now()): number {
  if (typeof grant.ghe !== "number") return ACCESS_TTL_SECONDS;
  const githubRemaining = Math.floor(grant.ghe - now / 1000);
  return Math.max(0, Math.min(ACCESS_TTL_SECONDS, githubRemaining));
}

/** PKCE S256 verification: base64url(sha256(verifier)) === challenge. */
export function verifyPkce(verifier: string, challenge: string): boolean {
  if (!verifier || !challenge) return false;
  // RFC 7636 bounds the verifier at 43–128 characters.
  if (verifier.length < 43 || verifier.length > 128) return false;
  const computed = createHash("sha256").update(verifier).digest("base64url");
  return computed.length === challenge.length && timingSafeEqualString(computed, challenge);
}

/** Constant-time string compare for equal-length ASCII. */
function timingSafeEqualString(a: string, b: string): boolean {
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

/**
 * Whether a redirect URI may be registered / redirected to. Loopback and
 * https only — an http URL on a real host would put the authorization code
 * on the wire in clear text. Fragments are forbidden (RFC 6749 §3.1.2), and
 * the comparison at authorize time is exact string equality against the
 * registered list, so this is only the registration-time filter.
 */
export function isAllowedRedirectUri(value: string): boolean {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return false;
  }
  if (url.hash) return false;
  if (url.protocol === "https:") return true;
  // Native/desktop clients redirect to a loopback port (RFC 8252 §7.3).
  return (
    url.protocol === "http:" &&
    (url.hostname === "127.0.0.1" || url.hostname === "localhost" || url.hostname === "[::1]")
  );
}
