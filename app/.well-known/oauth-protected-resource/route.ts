import { protectedResourceMetadata, publicOrigin } from "@/lib/oauth/metadata";

// RFC 9728: describes /api/mcp as a protected resource and points at the
// authorization server that guards it (this same deployment).
export async function GET() {
  const origin = await publicOrigin();
  return Response.json(protectedResourceMetadata(origin), {
    headers: {
      "Cache-Control": "public, max-age=3600",
      "Access-Control-Allow-Origin": "*",
    },
  });
}
