// Forges the two credentials the harness needs to reach authenticated routes
// without an OAuth round trip to GitHub. Both are derived from this
// deployment's AUTH_SECRET, so they only work against a server started with
// the same one.
//
//   node session.mjs cookie   → `authjs.session-token=<jwe>`
//   node session.mjs mcp      → a sealed MCP access token
//
// This is why the harness must only ever be pointed at a local build with a
// throwaway AUTH_SECRET: handed a real one, these mint a real session.
import { createCipheriv, createHash, randomBytes } from "node:crypto";
import { pathToFileURL } from "node:url";

import { encode } from "@auth/core/jwt";

/** The identity every forged credential carries, matching fake-github.mjs. */
export const USER = {
  login: "testuser",
  id: 1,
  name: "Test User",
  email: "test@example.com",
  /** Stands in for a GitHub App user token; the stand-in never checks it. */
  accessToken: "perf-token",
};

export const WORKSPACE = { owner: "testuser", repo: "notes", branch: "main" };

function secret() {
  const value = process.env.AUTH_SECRET;
  if (!value) throw new Error("AUTH_SECRET is not set");
  return value;
}

/**
 * An Auth.js session cookie, as `name=value` ready for a `cookie:` header.
 * The salt is the cookie name, which is how Auth.js derives the key — so the
 * name here and the name in the header have to stay the same string.
 */
export async function sessionCookie() {
  const name = "authjs.session-token";
  const token = await encode({
    token: {
      name: USER.name,
      email: USER.email,
      sub: String(USER.id),
      accessToken: USER.accessToken,
      githubLogin: USER.login,
      githubId: USER.id,
    },
    secret: secret(),
    salt: name,
    maxAge: 7 * 24 * 60 * 60,
  });
  return `${name}=${token}`;
}

/**
 * An MCP access token, sealed exactly the way lib/oauth/tokens.ts seals one
 * (purpose "oauth-access", AES-256-GCM, key = sha256("websidian:<purpose>:<secret>")).
 * Reimplemented rather than imported because lib/auth/sealed.ts is
 * `server-only` and will not load outside a Next render.
 */
export function mcpAccessToken(ttlSeconds = 3600) {
  const purpose = "oauth-access";
  const key = createHash("sha256")
    .update(`websidian:${purpose}:${secret()}`)
    .digest();
  const payload = {
    sub: String(USER.id),
    login: USER.login,
    gh: USER.accessToken,
    workspace: `${WORKSPACE.owner}/${WORKSPACE.repo}`,
    workspaceId: 1,
    exp: Math.floor(Date.now() / 1000) + ttlSeconds,
  };
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  const ciphertext = Buffer.concat([
    cipher.update(JSON.stringify(payload), "utf8"),
    cipher.final(),
  ]);
  return Buffer.concat([iv, cipher.getAuthTag(), ciphertext]).toString(
    "base64url",
  );
}

// CLI, so run.sh can capture one into a variable — but only when this file is
// what node was asked to run, not when another script imports it.
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const which = process.argv[2];
  if (which === "cookie") console.log(await sessionCookie());
  else if (which === "mcp") console.log(mcpAccessToken());
  else {
    console.error("usage: node session.mjs cookie|mcp");
    process.exit(2);
  }
}
