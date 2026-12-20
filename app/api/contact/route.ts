import type { NextRequest } from "next/server";

import { sendContact } from "@/lib/contact/send";
import { requestClientInfo } from "@/lib/security/audit";
import { crossOriginResponse, isSameOriginRequest } from "@/lib/security/origin";
import { enforceRateLimit, rateLimitResponse } from "@/lib/security/rate-limit";

/**
 * The contact form's endpoint (lib/contact/send.ts). Open to anyone — the
 * contact page needs no account — so it is held to this site's own pages,
 * a few messages per address per ten minutes, and a field no person fills in.
 */
const LIMIT = 5;
const WINDOW_MS = 10 * 60_000;

export async function POST(request: NextRequest) {
  if (!isSameOriginRequest(request)) return crossOriginResponse();

  const { ip } = requestClientInfo(request);
  const limit = await enforceRateLimit(`contact:${ip ?? "unknown"}`, LIMIT, WINDOW_MS);
  if (!limit.ok) return rateLimitResponse(limit.retryAfterSeconds);

  let body: { subject?: unknown; message?: unknown; page?: unknown; website?: unknown };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return Response.json({ error: "empty" }, { status: 400 });
  }

  // The hidden field: a person never sees it, a form-filling bot fills it.
  // Answered as if sent, so the bot learns nothing.
  if (typeof body.website === "string" && body.website.trim() !== "") {
    return Response.json({ ok: true });
  }

  const result = await sendContact({
    subject: typeof body.subject === "string" ? body.subject : "",
    message: typeof body.message === "string" ? body.message : "",
    page: typeof body.page === "string" ? body.page : null,
  });
  if (!result.ok) {
    return Response.json({ error: result.error }, { status: result.error === "empty" ? 400 : 502 });
  }
  return Response.json({ ok: true });
}
