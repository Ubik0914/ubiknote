import "server-only";

import { headers } from "next/headers";

/**
 * The public origin this deployment is reached at. Every OAuth URL a client
 * discovers has to be absolute and has to match the origin it discovered them
 * from, so this is the one place that decides it.
 *
 * `AUTH_URL` wins when set (it is already required for Auth.js, and unlike a
 * request header it cannot be spoofed by whoever is calling). Otherwise fall
 * back to the forwarded host, which is what Vercel gives us.
 */
export async function publicOrigin(): Promise<string> {
  const configured = process.env.AUTH_URL;
  if (configured) return configured.replace(/\/$/, "");
  const h = await headers();
  const host = h.get("x-forwarded-host") ?? h.get("host") ?? "localhost:3000";
  const proto = h.get("x-forwarded-proto") ?? (host.startsWith("localhost") ? "http" : "https");
  return `${proto}://${host}`;
}

/** RFC 8414 authorization-server metadata. */
export function authorizationServerMetadata(origin: string) {
  return {
    issuer: origin,
    authorization_endpoint: `${origin}/oauth/authorize`,
    token_endpoint: `${origin}/oauth/token`,
    registration_endpoint: `${origin}/oauth/register`,
    scopes_supported: ["workspace"],
    response_types_supported: ["code"],
    grant_types_supported: ["authorization_code", "refresh_token"],
    // Public clients only: there is no client_secret to authenticate with.
    token_endpoint_auth_methods_supported: ["none"],
    // OAuth 2.1: S256 only, no `plain`.
    code_challenge_methods_supported: ["S256"],
    service_documentation: `${origin}/docs`,
  };
}

/** RFC 9728 protected-resource metadata for the MCP endpoint. */
export function protectedResourceMetadata(origin: string) {
  return {
    resource: `${origin}/api/mcp`,
    authorization_servers: [origin],
    scopes_supported: ["workspace"],
    bearer_methods_supported: ["header"],
    resource_documentation: `${origin}/docs`,
  };
}

/**
 * The `WWW-Authenticate` value an unauthenticated MCP request answers with.
 * The `resource_metadata` pointer is the start of the discovery chain: the
 * client fetches it, finds this deployment listed as its own authorization
 * server, and registers itself from there.
 */
export function wwwAuthenticate(origin: string, error?: string, description?: string): string {
  const parts = [`Bearer realm="workspace"`, `resource_metadata="${origin}/.well-known/oauth-protected-resource"`];
  if (error) parts.push(`error="${error}"`);
  if (description) parts.push(`error_description="${description}"`);
  return parts.join(", ");
}
