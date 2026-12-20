import type { NextRequest } from "next/server";

import { readAsset, readConfig } from "@/lib/publish/publish-store";
import { enforceRateLimit, rateLimitResponse } from "@/lib/security/rate-limit";
import { requestClientInfo } from "@/lib/security/audit";

// An image copied with a published note (#867). Public: no session, no token
// — it reads only the publish store, never the repository, so it can serve
// nothing that was not published.

export async function GET(request: NextRequest): Promise<Response> {
  const q = request.nextUrl.searchParams;
  const owner = q.get("owner") ?? "";
  const repo = q.get("repo") ?? "";
  const path = q.get("path") ?? "";
  if (!owner || !repo || !path) return new Response("Not found", { status: 404 });

  const limit = await enforceRateLimit(`publish-asset:${requestClientInfo(request).ip ?? "unknown"}`, 600, 60_000);
  if (!limit.ok) return rateLimitResponse(limit.retryAfterSeconds);

  const [asset, config] = await Promise.all([readAsset(owner, repo, path), readConfig(owner, repo)]);
  if (!asset) return new Response("Not found", { status: 404 });
  return new Response(Buffer.from(asset.data, "base64"), {
    headers: {
      "Content-Type": asset.type,
      "Cache-Control": "public, max-age=300, stale-while-revalidate=3600",
      // As /api/github/asset: an SVG opened on its own runs no script.
      "Content-Security-Policy": "default-src 'none'; sandbox; style-src 'unsafe-inline'; frame-ancestors 'none'",
      "X-Frame-Options": "DENY",
      "X-Content-Type-Options": "nosniff",
      ...(config.indexable ? {} : { "X-Robots-Tag": "noindex" }),
    },
  });
}
