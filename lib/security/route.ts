import "server-only";

import type { NextRequest } from "next/server";
import type { JWT } from "next-auth/jwt";

import { auth } from "@/auth";
import { getSessionJwt } from "@/lib/auth/token";
import { githubErrorResponse } from "@/lib/github/errors";
import type { GithubRepo } from "@/lib/github/types";
import { auditLog, requestClientInfo, type AuditEntry } from "@/lib/security/audit";
import { crossOriginResponse, isSameOriginRequest } from "@/lib/security/origin";
import { enforceRateLimit, rateLimitResponse } from "@/lib/security/rate-limit";
import {
  checkBranchWritable,
  checkRepoAccess,
  resolveRepoAccess,
  type AccessMode,
} from "@/lib/security/repo-access";

/**
 * The guard preamble every workspace API route runs, in one place.
 *
 * All twenty routes under `app/api/` performed the same checks in the same
 * order — session, then token, then same-origin, then rate limit, then repo
 * access, then branch writability — and every one of them wrote it out by hand.
 * Seventeen repeated the session check, fifteen the rate limit, eleven the
 * same-origin check, eleven the repo access check. The README's promise that
 * "every API route verifies the target repository" was kept by eleven copies
 * agreeing with each other.
 *
 * Two things follow from that. A route added by a fork can omit a check and
 * still lint, typecheck, build and pass tests. And the order itself — cheap
 * local checks before anything that costs a GitHub round-trip, access before
 * the operation — was knowledge held only in the shape of the existing files.
 *
 * `access` is deliberately a **required** field with no default. A route
 * cannot be written without stating whether it reads, writes, or touches no
 * repository at all; omitting it is a compile error. That is the same tactic
 * `server-only` uses on the token boundary: a rule the build enforces rather
 * than one reviewers have to remember (#470).
 */

/**
 * What the route does to the target repository.
 *
 * - `read`  — any access level may proceed, including a public read-only
 *   viewer. Uses {@link resolveRepoAccess}.
 * - `write` — read-write access is required; a read-only viewer is refused.
 *   Uses {@link checkRepoAccess}, and checks the branch is writable.
 * - `none`  — the route touches no repository (e.g. the agent key, a link
 *   preview). No owner/repo is read and no access check runs.
 */
export type RouteAccess = "read" | "write" | "none";

/** Where the route reads `owner` / `repo` / `branch` from. */
export type RouteTarget = "query" | "body";

export type RouteGuards = {
  /** Required. See {@link RouteAccess}. */
  access: RouteAccess;
  /**
   * Where owner/repo/branch come from. Required unless `access` is `"none"`.
   * `"query"` reads the search params (GET); `"body"` parses the JSON body.
   */
  target?: RouteTarget;
  /**
   * Reject cross-origin requests. Defaults to true for anything but GET and
   * HEAD — a state-changing route should never be reachable cross-origin.
   */
  sameOrigin?: boolean;
  /** Per-user budget. Omit for a route with no budget of its own. */
  rateLimit?: { prefix: string; limit: number; windowMs: number };
  /**
   * Refuse a write to a protected default branch (BLOCK_DEFAULT_BRANCH_WRITES).
   * Defaults to true when `access` is `"write"`.
   */
  branchWritable?: boolean;
  /**
   * Shape of the guard failures. `"json"` (the default) answers
   * `{ error }`; `"text"` answers a bare string, for routes that stream a
   * non-JSON body and whose clients read `res.text()`.
   */
  errors?: "json" | "text";
};

/** Everything the guards resolved, handed to the route's own logic. */
export type RouteContext<B = Record<string, unknown>> = {
  request: NextRequest;
  /** The verified session JWT — carries the GitHub identity for audit logs. */
  jwt: JWT;
  /** The GitHub access token. Never null: a missing one is refused earlier. */
  token: string;
  /** Parsed JSON body, for `target: "body"`. `{}` otherwise. */
  body: B;
  searchParams: URLSearchParams;
  /**
   * Repository target. Empty strings when `access` is `"none"` — those routes
   * have no repository, and the type says so rather than pretending otherwise.
   */
  owner: string;
  repo: string;
  branch: string;
  /** Repo metadata from the access check. Null when `access` is `"none"`. */
  meta: GithubRepo | null;
  /** Whether the user may write. Always `"readwrite"` for `access: "write"`. */
  mode: AccessMode | null;
  /**
   * Write one audit entry (lib/security/audit.ts). Who, which repository and
   * from where are filled in here — the one place the `vaulter_audit` common
   * fields are put together — so a route names only what it did. A route
   * that resolves no repository (`access: "none"`) passes the repository the
   * entry is about itself.
   */
  audit: (entry: AuditFields) => void;
};

/** What a route says about one audited operation; the rest is the wrapper's. */
export type AuditFields = DistributiveOmit<
  AuditEntry,
  "user_login" | "user_id" | "repo_id" | "repo_full_name" | "ip" | "user_agent"
> & { repo_id?: number; repo_full_name?: string };

type DistributiveOmit<T, K extends PropertyKey> = T extends unknown ? Omit<T, K> : never;

type Handler<B> = (ctx: RouteContext<B>) => Promise<Response> | Response;

function fail(errors: "json" | "text", message: string, status: number): Response {
  return errors === "text"
    ? new Response(message, { status })
    : Response.json({ error: message }, { status });
}

/** A GitHub error thrown by the access check, in the route's error shape. */
async function accessErrorResponse(
  error: unknown,
  errors: "json" | "text",
): Promise<Response> {
  const response = githubErrorResponse(error);
  if (errors === "json") return response;
  const { error: message } = (await response.json()) as { error: string };
  const headers = new Headers();
  const retryAfter = response.headers.get("Retry-After");
  if (retryAfter) headers.set("Retry-After", retryAfter);
  return new Response(message, { status: response.status, headers });
}

/**
 * Wraps a route handler in the guard sequence.
 *
 * The order below is the contract, and it is the order the hand-written
 * preambles used: refuse cheaply before spending a GitHub round-trip, and
 * never touch a repository before establishing the caller may.
 */
export function withWorkspaceRoute<B = Record<string, unknown>>(
  guards: RouteGuards,
  handler: Handler<B>,
): (request: NextRequest) => Promise<Response> {
  const errors = guards.errors ?? "json";
  const branchWritable = guards.branchWritable ?? guards.access === "write";

  return async function guardedRoute(request: NextRequest): Promise<Response> {
    // 1. Same-origin. First because it is free and needs nothing else.
    const method = request.method.toUpperCase();
    const requireSameOrigin =
      guards.sameOrigin ?? (method !== "GET" && method !== "HEAD");
    if (requireSameOrigin && !isSameOriginRequest(request)) {
      return crossOriginResponse();
    }

    // 2. Session. `auth()` alone is not the gate — a signed-in session whose
    //    GitHub token has gone is still not allowed through (step 3).
    const session = await auth();
    if (!session) return fail(errors, "Unauthorized", 401);

    // 3. The GitHub token, read from the encrypted JWT (never the session).
    const jwt = await getSessionJwt();
    const token = jwt?.accessToken;
    if (!jwt || typeof token !== "string" || !token) {
      return fail(errors, "Missing GitHub token", 401);
    }

    // 4. Rate limit, keyed on the GitHub identity rather than the session, so
    //    signing out and back in doesn't reset the budget.
    if (guards.rateLimit) {
      const { prefix, limit: max, windowMs } = guards.rateLimit;
      const key = `${prefix}:${jwt.githubId ?? jwt.githubLogin ?? "unknown"}`;
      const limit = await enforceRateLimit(key, max, windowMs);
      if (!limit.ok) return rateLimitResponse(limit.retryAfterSeconds);
    }

    // 5. Input. A body route parses JSON here so a malformed one is refused
    //    before any repository work.
    const searchParams = request.nextUrl.searchParams;
    let body = {} as B;
    if (guards.target === "body") {
      let parsed: unknown;
      try {
        parsed = await request.json();
      } catch {
        return fail(errors, "Invalid JSON body", 400);
      }
      // `null`, a number or an array is valid JSON but not a request body:
      // every field read below expects an object.
      if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
        return fail(errors, "Invalid JSON body", 400);
      }
      body = parsed as B;
    }

    let owner = "";
    let repo = "";
    let branch = "";
    let meta: GithubRepo | null = null;
    let mode: AccessMode | null = null;

    if (guards.access !== "none") {
      const from = (key: string): string => {
        if (guards.target === "body") {
          const value = (body as Record<string, unknown>)[key];
          return typeof value === "string" ? value : "";
        }
        return searchParams.get(key) ?? "";
      };
      owner = from("owner");
      repo = from("repo");
      // A read names its ref; a write names the branch it commits to.
      branch = from("branch") || from("ref");

      if (!owner || !repo) {
        return fail(errors, "owner and repo are required", 400);
      }

      // 6. Repo access. `write` uses the strict check, which refuses the
      //    public read-only path; `read` allows it.
      //    Both read the repository from GitHub, which throws for a missing
      //    or inaccessible one; that maps to the same status the routes'
      //    own error handling gives (404, 403, a 429 for GitHub's limit).
      try {
        if (guards.access === "write") {
          // The strict check: a public read-only viewer is refused here, so a
          // write route can never reach its handler for one.
          const access = await checkRepoAccess(token, owner, repo);
          if (!access.ok) return access.error;
          meta = access.meta;
          mode = "readwrite";
        } else {
          const access = await resolveRepoAccess(token, owner, repo);
          if (!access.ok) return access.error;
          meta = access.meta;
          mode = access.mode;
        }
      } catch (error) {
        return accessErrorResponse(error, errors);
      }

      // 7. Branch writability, once the repo's default branch is known.
      if (branchWritable && branch) {
        const blocked = checkBranchWritable(meta, branch);
        if (blocked) return blocked;
      }
    }

    const audit = (entry: AuditFields) => {
      // Read when an entry is written, not up front: most requests write none.
      const client = requestClientInfo(request);
      auditLog({
        user_login: jwt.githubLogin ?? null,
        user_id: jwt.githubId ?? null,
        repo_id: meta?.id ?? 0,
        repo_full_name: meta?.full_name ?? `${owner}/${repo}`,
        ip: client.ip,
        user_agent: client.userAgent,
        ...entry,
      } as AuditEntry);
    };

    return handler({
      request,
      jwt,
      token,
      body,
      searchParams,
      owner,
      repo,
      branch,
      meta,
      mode,
      audit,
    });
  };
}
