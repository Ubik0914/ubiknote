import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";

// The other half of #470. `withWorkspaceRoute` makes the guard sequence
// impossible to get wrong *inside* a route that uses it; this makes it
// impossible to add a route that quietly doesn't. Every exported HTTP method
// under app/ either goes through the wrapper or sits on the list below with
// the reason it guards itself differently. A new route that does neither
// fails here, in CI, rather than in review.

const ROOT = join(__dirname, "..", "..");
const APP = join(ROOT, "app");

/** Routes outside the wrapper, and why. Keyed by path from the repo root. */
const EXEMPT: Record<string, string> = {
  "app/api/auth/[...nextauth]/route.ts": "Auth.js's own handlers: this is where a session starts.",
  "app/api/auth/signout-expired/route.ts":
    "Clears a session whose GitHub token is gone, so it cannot require one.",
  "app/api/url-to-markdown/route.ts":
    "Signed-in requests go through withWorkspaceRoute; signed-out ones (the local workspace) are held to same-origin and an IP budget.",
  "app/api/publish/asset/route.ts":
    "Public images of published notes: reads only the publish store, never the repository, under an IP budget.",
  "app/api/contact/route.ts":
    "Public contact form: no session, guarded by an IP budget and a honeypot.",
  "app/api/mcp/route.ts":
    "MCP clients authenticate with a sealed OAuth bearer token, not a browser session.",
  "app/oauth/register/route.ts": "OAuth dynamic client registration: public by specification.",
  "app/oauth/token/route.ts": "OAuth token endpoint: authenticated by the grant it is sent.",
  "app/oauth/authorize/decision/route.ts":
    "OAuth consent: session and same-origin checked, no GitHub token or repository involved.",
  "app/docs-source.json/route.ts":
    "Static public document: docs/*.md, already readable by anyone at /docs. Takes no input.",
  "app/.well-known/assetlinks.json/route.ts": "Static public document.",
  "app/.well-known/oauth-authorization-server/route.ts": "Public OAuth metadata.",
  "app/.well-known/oauth-protected-resource/route.ts": "Public OAuth metadata.",
};

const METHODS = ["GET", "HEAD", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"];

function routeFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return routeFiles(path);
    return entry.name === "route.ts" ? [path] : [];
  });
}

/**
 * Exported methods that do not reach `withWorkspaceRoute`. A method counts as
 * wrapped when it is itself `export const M = withWorkspaceRoute(…)`, or when
 * it is a thin function (a tracing shim, say) that calls a handler declared as
 * `const h = withWorkspaceRoute(…)` in the same file.
 */
function unwrappedMethods(source: string): string[] {
  const wrapped = new Set(
    [...source.matchAll(/const\s+(\w+)\s*=\s*withWorkspaceRoute\b/g)].map((m) => m[1]),
  );
  return METHODS.filter((method) => {
    if (new RegExp(`export\\s+const\\s+${method}\\s*=\\s*withWorkspaceRoute\\b`).test(source)) {
      return false;
    }
    const fn = new RegExp(`export\\s+(?:async\\s+)?function\\s+${method}\\b[^{]*\\{([\\s\\S]*?)\\n\\}`)
      .exec(source);
    if (fn) {
      const calls = [...fn[1].matchAll(/\b(\w+)\s*\(/g)].map((m) => m[1]);
      return !calls.some((name) => wrapped.has(name));
    }
    // Exported some other way (`export const { GET } = …`, `export const M = …`).
    return new RegExp(`export\\s+const\\s+(?:${method}\\b|\\{[^}]*\\b${method}\\b)`).test(source);
  });
}

describe("API route guard coverage", () => {
  const files = routeFiles(APP).map((path) => relative(ROOT, path).split("\\").join("/"));

  it("finds the routes it is meant to police", () => {
    expect(files).toContain("app/api/github/file/route.ts");
    expect(files.length).toBeGreaterThan(20);
  });

  it.each(files.filter((file) => !(file in EXEMPT)))(
    "%s runs every method through withWorkspaceRoute",
    (file) => {
      const source = readFileSync(join(ROOT, file), "utf8");
      expect(unwrappedMethods(source)).toEqual([]);
    },
  );

  // A stale entry would let a route that no longer exists vouch for one
  // added later at the same path without anyone reading the reason again.
  it("lists no exemption for a route that does not exist", () => {
    expect(Object.keys(EXEMPT).filter((file) => !files.includes(file))).toEqual([]);
  });

  it("detects a method that skips the wrapper", () => {
    expect(
      unwrappedMethods(
        "export const GET = withWorkspaceRoute({ access: \"none\" }, h);\n" +
          "export async function POST(request) {\n  return Response.json({});\n}\n",
      ),
    ).toEqual(["POST"]);
    expect(
      unwrappedMethods(
        "const handle = withWorkspaceRoute({ access: \"read\" }, h);\n" +
          "export async function GET(request) {\n  return trace(() => handle(request));\n}\n",
      ),
    ).toEqual([]);
  });
});
