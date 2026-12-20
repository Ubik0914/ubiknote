import type { NextRequest } from "next/server";

import { executeMcpTool, mcpInstructions, mcpResources, MCP_TOOLS } from "@/lib/mcp/tools";
import { withGithubTrace } from "@/lib/github/trace";
import { handleMessage, parseMessage } from "@/lib/mcp/rpc";
import { publicOrigin, wwwAuthenticate } from "@/lib/oauth/metadata";
import { openAccessToken } from "@/lib/oauth/tokens";
import { requestClientInfo } from "@/lib/security/audit";
import { enforceRateLimit, rateLimitResponse } from "@/lib/security/rate-limit";

/**
 * The MCP endpoint an external client (claude.ai's custom connectors, Claude
 * Desktop, any other MCP host) talks to.
 *
 * Authentication is the sealed OAuth access token from /oauth/token, carried
 * as a bearer. It names one user and one workspace; everything the tools can do
 * is bounded by that pair plus the guards lib/mcp/tools.ts inherits from the
 * rest of the app. A request without a usable token gets a 401 whose
 * `WWW-Authenticate` points at the protected-resource metadata, which is how
 * a client discovers where to register and send the user.
 */

const MCP_LIMIT = 120;
const MCP_WINDOW_MS = 60_000;
const MAX_BODY_BYTES = 1024 * 1024;

async function unauthorized(error: string, description: string) {
  const origin = await publicOrigin();
  return Response.json(
    { error, error_description: description },
    {
      status: 401,
      headers: {
        "WWW-Authenticate": wwwAuthenticate(origin, error, description),
        "Cache-Control": "no-store",
      },
    },
  );
}

/** A GET here is not a stream to open — it is how a client discovers it needs
 * to authenticate, so answer with the same challenge a bad token gets. */
export async function GET() {
  return unauthorized("invalid_token", "Authenticate with an access token from /oauth/token.");
}

export async function POST(request: NextRequest) {
  return withGithubTrace("api:mcp.POST", () => handlePost(request));
}

async function handlePost(request: NextRequest) {
  const header = request.headers.get("authorization") ?? "";
  const bearer = header.toLowerCase().startsWith("bearer ") ? header.slice(7).trim() : "";
  if (!bearer) {
    return unauthorized("invalid_request", "A bearer access token is required.");
  }
  const grant = openAccessToken(bearer);
  if (!grant) {
    return unauthorized("invalid_token", "The access token is invalid or has expired.");
  }

  const limit = await enforceRateLimit(
    `mcp:${grant.sub || "unknown"}`,
    MCP_LIMIT,
    MCP_WINDOW_MS,
  );
  if (!limit.ok) return rateLimitResponse(limit.retryAfterSeconds);

  const body = await request.text();
  if (Buffer.byteLength(body, "utf-8") > MAX_BODY_BYTES) {
    return Response.json({ error: "Request too large" }, { status: 413 });
  }

  const parsed = parseMessage(body);
  // parseMessage answers with a JSON-RPC error object when the body isn't a
  // request at all; hand that straight back.
  if (!parsed.ok) {
    return Response.json(parsed.response, {
      status: 400,
      headers: { "Cache-Control": "no-store" },
    });
  }
  const message = parsed.request;

  const info = requestClientInfo(request);
  const response = await handleMessage(message, {
    tools: MCP_TOOLS,
    serverInfo: { name: "vaulter", version: "0.1.0" },
    // Only `initialize` calls this, so the read it costs is once per
    // connection rather than once per request.
    instructions: () => mcpInstructions(grant),
    resources: mcpResources({ grant, ip: info.ip, userAgent: info.userAgent }),
    run: (name, args) =>
      executeMcpTool(name, args, { grant, ip: info.ip, userAgent: info.userAgent }),
  });

  if (response === null) {
    // A notification takes no reply (JSON-RPC); the transport acknowledges it
    // with 202 and an empty body.
    return new Response(null, { status: 202 });
  }

  return Response.json(response, { headers: { "Cache-Control": "no-store" } });
}
