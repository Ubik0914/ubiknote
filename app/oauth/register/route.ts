import type { NextRequest } from "next/server";

import { isAllowedRedirectUri, sealClient } from "@/lib/oauth/tokens";
import { enforceRateLimit, rateLimitResponse } from "@/lib/security/rate-limit";
import { requestClientInfo } from "@/lib/security/audit";

/**
 * Dynamic Client Registration (RFC 7591).
 *
 * Open to anyone, deliberately: an MCP client registers itself before any
 * user is involved, and refusing unknown clients would mean no connector
 * could ever be added. Registering grants nothing on its own — the client
 * still has to send a real user through /oauth/authorize, who has to sign in
 * with GitHub and pick a workspace. What registration fixes is the redirect_uri
 * allowlist for that client, which is what actually keeps an authorization
 * code from being redirected somewhere else.
 *
 * There is no client table: the `client_id` handed back *is* the sealed
 * registration (lib/oauth/tokens.ts).
 */

// Registration is cheap but not free, and it is unauthenticated — cap it per
// caller so it cannot be used to burn CPU sealing payloads in a loop.
const REGISTER_LIMIT = 20;
const REGISTER_WINDOW_MS = 60_000;

const MAX_REDIRECT_URIS = 10;
const MAX_NAME_LENGTH = 200;

type Body = {
  redirect_uris?: unknown;
  client_name?: unknown;
  grant_types?: unknown;
  token_endpoint_auth_method?: unknown;
};

function invalid(description: string, status = 400) {
  return Response.json(
    { error: "invalid_client_metadata", error_description: description },
    { status },
  );
}

export async function POST(request: NextRequest) {
  const client = requestClientInfo(request);
  const limit = await enforceRateLimit(
    `oauth-register:${client.ip ?? "unknown"}`,
    REGISTER_LIMIT,
    REGISTER_WINDOW_MS,
  );
  if (!limit.ok) return rateLimitResponse(limit.retryAfterSeconds);

  let body: Body;
  try {
    body = (await request.json()) as Body;
  } catch {
    return invalid("Body must be JSON.");
  }

  const uris = body.redirect_uris;
  if (!Array.isArray(uris) || uris.length === 0 || uris.length > MAX_REDIRECT_URIS) {
    return invalid("redirect_uris must be a non-empty array.");
  }
  const redirectUris: string[] = [];
  for (const uri of uris) {
    if (typeof uri !== "string" || !isAllowedRedirectUri(uri)) {
      return invalid(
        "Each redirect_uri must be an https URL (or an http loopback address) with no fragment.",
      );
    }
    redirectUris.push(uri);
  }

  // We only issue public clients, so the only auth method we can honor is
  // "none". Say so rather than silently issuing something the client will
  // then try to use with a secret it never received.
  const authMethod = body.token_endpoint_auth_method;
  if (authMethod !== undefined && authMethod !== "none") {
    return invalid("Only public clients are supported (token_endpoint_auth_method: none).");
  }
  if (Array.isArray(body.grant_types)) {
    const unsupported = body.grant_types.filter(
      (g) => g !== "authorization_code" && g !== "refresh_token",
    );
    if (unsupported.length > 0) {
      return invalid("Only authorization_code and refresh_token are supported.");
    }
  }

  const name =
    typeof body.client_name === "string" && body.client_name.trim().length > 0
      ? body.client_name.trim().slice(0, MAX_NAME_LENGTH)
      : undefined;

  const issuedAt = Math.floor(Date.now() / 1000);
  const clientId = sealClient({ redirectUris, name, iat: issuedAt });

  return Response.json(
    {
      client_id: clientId,
      client_id_issued_at: issuedAt,
      redirect_uris: redirectUris,
      ...(name ? { client_name: name } : {}),
      grant_types: ["authorization_code", "refresh_token"],
      response_types: ["code"],
      token_endpoint_auth_method: "none",
    },
    { status: 201, headers: { "Cache-Control": "no-store" } },
  );
}
