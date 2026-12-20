import type { NextRequest } from "next/server";

import { refreshGithubAccessToken } from "@/lib/auth/refresh";
import { consumeOnce } from "@/lib/oauth/replay";
import {
  CODE_TTL_SECONDS,
  accessTtlFor,
  openClient,
  openCode,
  openRefreshToken,
  sealAccessToken,
  sealRefreshToken,
  verifyPkce,
  type Grant,
} from "@/lib/oauth/tokens";
import { auditLog, requestClientInfo } from "@/lib/security/audit";
import { enforceRateLimit, rateLimitResponse } from "@/lib/security/rate-limit";

/**
 * The token endpoint. Two grants:
 *
 * - `authorization_code` — trades the code from /oauth/authorize for an
 *   access token (and a refresh token), after checking PKCE, the client, the
 *   redirect_uri, and that the code has not already been redeemed.
 * - `refresh_token` — issues a fresh pair. When the GitHub App expires user
 *   tokens, this is also where the underlying GitHub token gets refreshed;
 *   GitHub rotates its refresh token on every use, so the rotated value rides
 *   out inside the new refresh token. One rotation in, one rotation out.
 *
 * Public clients only: there is no client_secret to check. What stands in for
 * it is PKCE plus the exact redirect_uri, which is the OAuth 2.1 shape.
 */

const TOKEN_LIMIT = 60;
const TOKEN_WINDOW_MS = 60_000;

// Outlive the code itself so a replay arriving just after expiry is still
// recognised as a replay rather than merely stale.
const REPLAY_TTL_MS = (CODE_TTL_SECONDS + 60) * 1000;

function tokenError(error: string, description?: string, status = 400) {
  return Response.json(
    { error, ...(description ? { error_description: description } : {}) },
    { status, headers: { "Cache-Control": "no-store", Pragma: "no-cache" } },
  );
}

function tokenResponse(accessToken: string, refreshToken: string, expiresIn: number) {
  return Response.json(
    {
      access_token: accessToken,
      token_type: "Bearer",
      expires_in: expiresIn,
      refresh_token: refreshToken,
      scope: "workspace",
    },
    { headers: { "Cache-Control": "no-store", Pragma: "no-cache" } },
  );
}

export async function POST(request: NextRequest) {
  const info = requestClientInfo(request);
  const limit = await enforceRateLimit(
    `oauth-token:${info.ip ?? "unknown"}`,
    TOKEN_LIMIT,
    TOKEN_WINDOW_MS,
  );
  if (!limit.ok) return rateLimitResponse(limit.retryAfterSeconds);

  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return tokenError("invalid_request", "Body must be application/x-www-form-urlencoded.");
  }
  const field = (key: string): string => {
    const value = form.get(key);
    return typeof value === "string" ? value : "";
  };

  const grantType = field("grant_type");
  if (grantType === "authorization_code") {
    return handleAuthorizationCode(field, info);
  }
  if (grantType === "refresh_token") {
    return handleRefresh(field, info);
  }
  return tokenError("unsupported_grant_type");
}

async function handleAuthorizationCode(
  field: (key: string) => string,
  info: { ip: string | null; userAgent: string | null },
) {
  const code = openCode(field("code"));
  if (!code) {
    // Covers forged, tampered, expired, and sealed-under-a-rotated-secret.
    return tokenError("invalid_grant", "The authorization code is invalid or has expired.");
  }

  const clientId = field("client_id");
  if (!clientId || clientId !== code.clientId) {
    return tokenError("invalid_grant", "This code was issued to a different client.");
  }
  const client = openClient(clientId);
  if (!client) {
    return tokenError("invalid_client", "Unknown client_id.", 401);
  }
  // RFC 6749 §4.1.3: the redirect_uri must match the one in the authorization
  // request, which we sealed into the code.
  if (field("redirect_uri") !== code.redirectUri) {
    return tokenError("invalid_grant", "redirect_uri does not match the authorization request.");
  }
  if (!verifyPkce(field("code_verifier"), code.challenge)) {
    return tokenError("invalid_grant", "PKCE verification failed.");
  }

  // Last, so a replay that fails any check above hasn't burned the code.
  if (!(await consumeOnce(code.jti, REPLAY_TTL_MS))) {
    return tokenError("invalid_grant", "This authorization code has already been used.");
  }

  auditLog({
    user_login: code.login || null,
    user_id: code.sub ? Number(code.sub) : null,
    repo_id: code.workspaceId,
    repo_full_name: code.workspace,
    op: "oauth-token",
    client_name: client.name ?? null,
    ip: info.ip,
    user_agent: info.userAgent,
  });

  return issuePair(code, clientId);
}

async function handleRefresh(
  field: (key: string) => string,
  info: { ip: string | null; userAgent: string | null },
) {
  const grant = openRefreshToken(field("refresh_token"));
  if (!grant) {
    return tokenError("invalid_grant", "The refresh token is invalid or has expired.");
  }
  const clientId = field("client_id");
  if (clientId && clientId !== grant.clientId) {
    return tokenError("invalid_grant", "This refresh token was issued to a different client.");
  }
  const client = openClient(grant.clientId);

  let refreshed: Grant = grant;
  // Only when the GitHub App expires user tokens is there anything to refresh;
  // otherwise `ghe` is absent and the embedded token keeps working. GitHub
  // rotates its refresh token on every use, so the rotated value has to ride
  // back out inside the new refresh token below or the next refresh fails.
  if (typeof grant.ghe === "number" && grant.ghr && Date.now() / 1000 >= grant.ghe - 300) {
    const next = await refreshGithubAccessToken({
      refreshToken: grant.ghr,
      refreshTokenExpiresAt: grant.ghre,
    });
    if (next.error || typeof next.accessToken !== "string") {
      return tokenError(
        "invalid_grant",
        "The GitHub authorization behind this connection has expired. Reconnect the app.",
      );
    }
    refreshed = {
      ...grant,
      gh: next.accessToken,
      ghr: typeof next.refreshToken === "string" ? next.refreshToken : grant.ghr,
      ghe: typeof next.expiresAt === "number" ? next.expiresAt : undefined,
      ghre:
        typeof next.refreshTokenExpiresAt === "number" ? next.refreshTokenExpiresAt : grant.ghre,
    };
  }

  auditLog({
    user_login: refreshed.login || null,
    user_id: refreshed.sub ? Number(refreshed.sub) : null,
    repo_id: refreshed.workspaceId,
    repo_full_name: refreshed.workspace,
    op: "oauth-refresh",
    client_name: client?.name ?? null,
    ip: info.ip,
    user_agent: info.userAgent,
  });

  return issuePair(refreshed, grant.clientId);
}

function issuePair(grant: Grant, clientId: string) {
  const expiresIn = accessTtlFor(grant);
  if (expiresIn <= 0) {
    return tokenError(
      "invalid_grant",
      "The GitHub authorization behind this connection has expired. Reconnect the app.",
    );
  }
  const accessToken = sealAccessToken(grant, expiresIn);
  const refreshToken = sealRefreshToken({ ...grant, clientId });
  return tokenResponse(accessToken, refreshToken, expiresIn);
}
