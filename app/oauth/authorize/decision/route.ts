import type { NextRequest } from "next/server";

import { auth } from "@/auth";
import { getSessionJwt } from "@/lib/auth/token";
import { openClient, sealCode } from "@/lib/oauth/tokens";
import { checkRepoAccess } from "@/lib/security/repo-access";
import { auditLog, requestClientInfo } from "@/lib/security/audit";
import { crossOriginResponse, isSameOriginRequest } from "@/lib/security/origin";

/**
 * Where the consent form in ../page.tsx posts. Issues the authorization code
 * (or an error) and redirects back to the client.
 *
 * Everything is re-validated here rather than trusted from the form: the
 * form is just a request like any other, and the fields it carries are only
 * as good as the sealed `client_id` they are checked against.
 */

function errorRedirect(redirectUri: string, state: string, error: string, description?: string) {
  const url = new URL(redirectUri);
  url.searchParams.set("error", error);
  if (description) url.searchParams.set("error_description", description);
  if (state) url.searchParams.set("state", state);
  return Response.redirect(url.toString(), 303);
}

function problem(title: string, detail: string, status = 400) {
  // Deliberately NOT a redirect: we only reach this when the redirect target
  // itself is unverified, and bouncing an error to an unverified URL is the
  // open redirect this endpoint has to avoid.
  return new Response(
    `<!doctype html><meta charset="utf-8"><title>${title}</title>` +
      `<body style="font:14px system-ui;margin:3rem auto;max-width:32rem;padding:0 1rem">` +
      `<h1 style="font-size:1.1rem">${title}</h1><p>${detail}</p>` +
      `<p style="color:#666">Nothing was shared. You can close this window.</p>`,
    { status, headers: { "Content-Type": "text/html; charset=utf-8" } },
  );
}

export async function POST(request: NextRequest) {
  if (!isSameOriginRequest(request)) {
    return crossOriginResponse();
  }

  const session = await auth();
  const jwt = session ? await getSessionJwt() : null;
  const token = jwt?.accessToken;
  if (!token) {
    return problem("Session expired", "Sign in again and reconnect from the app.", 401);
  }

  const form = await request.formData();
  const field = (key: string): string => {
    const value = form.get(key);
    return typeof value === "string" ? value : "";
  };

  const clientId = field("client_id");
  const redirectUri = field("redirect_uri");
  const state = field("state");

  const client = clientId ? openClient(clientId) : null;
  if (!client) {
    return problem("Unrecognized app", "This request's client_id was not issued by this server.");
  }
  if (!redirectUri || !client.redirectUris.includes(redirectUri)) {
    return problem(
      "Redirect address doesn't match",
      "The address this app asked to be sent back to isn't one it registered.",
    );
  }

  // From here the redirect target is verified, so protocol errors can travel
  // back to the client the way the spec expects.
  if (field("decision") !== "allow") {
    return errorRedirect(redirectUri, state, "access_denied", "The user declined.");
  }
  if (field("response_type") !== "code") {
    return errorRedirect(redirectUri, state, "unsupported_response_type");
  }
  const challenge = field("code_challenge");
  if (!challenge || field("code_challenge_method") !== "S256") {
    return errorRedirect(
      redirectUri,
      state,
      "invalid_request",
      "PKCE with code_challenge_method=S256 is required.",
    );
  }

  const workspace = field("workspace");
  const [owner, repo] = workspace.split("/");
  if (!owner || !repo || workspace.split("/").length !== 2) {
    return errorRedirect(redirectUri, state, "invalid_request", "Pick a workspace.");
  }

  // The workspace came from a form field, so prove the user really may write to it
  // — the same check every write route makes, against the App's installation.
  const access = await checkRepoAccess(token, owner, repo);
  if (!access.ok) {
    return errorRedirect(
      redirectUri,
      state,
      "access_denied",
      "That workspace isn't connected to the app for this account.",
    );
  }

  const code = sealCode({
    sub: String(jwt.githubId ?? ""),
    login: jwt.githubLogin ?? "",
    gh: token,
    ghr: typeof jwt.refreshToken === "string" ? jwt.refreshToken : undefined,
    ghe: typeof jwt.expiresAt === "number" ? jwt.expiresAt : undefined,
    ghre:
      typeof jwt.refreshTokenExpiresAt === "number" ? jwt.refreshTokenExpiresAt : undefined,
    workspace: access.meta.full_name,
    workspaceId: access.meta.id,
    // A box of its own on the consent screen, unticked unless the person ticks it.
    protocolWrite: field("protocol_write") === "on",
    clientId,
    redirectUri,
    challenge,
  });

  const info = requestClientInfo(request);
  auditLog({
    user_login: jwt.githubLogin ?? null,
    user_id: jwt.githubId ?? null,
    repo_id: access.meta.id,
    repo_full_name: access.meta.full_name,
    op: "oauth-authorize",
    client_name: client.name ?? null,
    ip: info.ip,
    user_agent: info.userAgent,
  });

  const url = new URL(redirectUri);
  url.searchParams.set("code", code);
  if (state) url.searchParams.set("state", state);
  return Response.redirect(url.toString(), 303);
}
