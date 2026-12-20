import { authorizationServerMetadata, publicOrigin } from "@/lib/oauth/metadata";

// RFC 8414. An MCP client that gets a 401 from /api/mcp follows the
// resource-metadata pointer to /.well-known/oauth-protected-resource, which
// names this deployment as its authorization server, and lands here to find
// out where to register and where to send the user.
export async function GET() {
  const origin = await publicOrigin();
  return Response.json(authorizationServerMetadata(origin), {
    headers: {
      // Public, cacheable, but short enough that changing AUTH_URL takes
      // effect the same day.
      "Cache-Control": "public, max-age=3600",
      "Access-Control-Allow-Origin": "*",
    },
  });
}
