import { GITHUB_API_URL, GITHUB_WEB_URL } from "@/lib/github/hosts";
import { getRepo } from "@/lib/github/tree";
import { withWorkspaceRoute, type RouteContext } from "@/lib/security/route";
import {
  type RepoRef,
  clearRegistration,
  getRegistration,
  getTransferCredentials,
  recordRun,
  setEnabled,
  setRegistration,
} from "@/lib/gitlab-backup/credentials";
import {
  auditFields,
  classifyGithubFailure,
  decideRun,
  jstDay,
  redact,
} from "@/lib/gitlab-backup/policy";
import { describeProject, projectWebUrl } from "@/lib/gitlab-backup/project";
import { LIMITS, runTransfer, withinSizeLimit } from "@/lib/gitlab-backup/transfer";
import { BRAND } from "@/lib/branding";

/**
 * The GitLab 退避コピー's one endpoint: what is registered, registering it,
 * and running today's copy.
 *
 * Reached from the Files tab, on a GitHub workspace the caller can write to.
 * The setup it expects of GitLab is documented at /docs/gitlab-backup.
 *
 * Everything here is scoped by the GitHub repository the caller names, and
 * that scope is re-checked against the App installation on every request —
 * the same guard every write route uses (lib/security/route.ts, #470). A
 * token registered for one workspace can never be reached by naming another.
 */

export const runtime = "nodejs";
/** The first copy fetches a repository; a request-shaped timeout is not enough. */
export const maxDuration = 300;

const RATE_LIMIT = 20;
const RATE_WINDOW_MS = 60_000;

/** Only one copy at a time per instance: a fetch and a push are not cheap. */
const running = new Set<string>();
const MAX_CONCURRENT = 2;

/**
 * The guards every method shares: strict repo access, since every action here
 * either writes the registration into the workspace or acts for it, and a
 * budget of its own. The registration lives on the default branch whatever
 * branch the caller is on, so there is no branch to check.
 */
const GUARDS = {
  access: "write",
  rateLimit: { prefix: "gitlab-backup", limit: RATE_LIMIT, windowMs: RATE_WINDOW_MS },
  branchWritable: false,
} as const;

type Context = {
  repoId: number;
  /** False when the ciphertext in the workspace would be world-readable. */
  isPrivate: boolean;
  /** Where the registration file is read and written. */
  ref: RepoRef;
  /** As GitHub reports it, in KiB. 0 when the API did not say. */
  sizeKiB: number;
  fullName: string;
  branch: string;
  cloneUrl: string;
  token: string;
  audit: RouteContext["audit"];
};

async function openContext<B>({
  token,
  owner,
  repo,
  meta,
  audit,
}: RouteContext<B>): Promise<Context> {
  // `access: "write"` guarantees the metadata; the wrapper refused otherwise.
  const repoMeta = meta!;

  // Visibility, read fresh rather than from the access check's 60-second
  // metadata cache. Everywhere else a minute of staleness is fine; here it
  // decides whether a secret may be written into the repository, and a repo
  // that went public a minute ago is already public. On a failed read the
  // cached answer stands — it is at most a minute old and came from the same
  // place, which beats refusing to back anything up over a transient blip.
  let isPrivate = repoMeta.private;
  try {
    isPrivate = (await getRepo(token, owner, repo)).private;
  } catch {
    // Keep the cached value.
  }

  return {
    repoId: repoMeta.id,
    isPrivate,
    ref: {
      token,
      owner,
      repo,
      branch: repoMeta.default_branch,
    },
    sizeKiB: repoMeta.size ?? 0,
    fullName: repoMeta.full_name,
    branch: repoMeta.default_branch,
    cloneUrl: `${GITHUB_WEB_URL}/${repoMeta.full_name}.git`,
    token,
    audit,
  };
}

/** What is registered for this workspace. Never the token. */
export const GET = withWorkspaceRoute({ ...GUARDS, target: "query" }, async (route) => {
  const ctx = await openContext(route);

  const registration = await getRegistration(ctx.ref, ctx.repoId);
  return Response.json(
    {
      registered: registration !== null,
      project: registration ? describeProject(registration.project) : null,
      /** The project's page, so the screen can link to it. Never the Git URL. */
      projectUrl: registration ? projectWebUrl(registration.project) : null,
      /** The repository being copied, so both ends are named on screen. */
      source: { fullName: ctx.fullName, url: `${GITHUB_WEB_URL}/${ctx.fullName}` },
      state: registration?.state ?? null,
    },
    { headers: { "Cache-Control": "no-store" } },
  );
});

type PostBody = {
  owner?: string;
  repo?: string;
  action?: "register" | "enable" | "disable" | "run";
  projectUrl?: string;
  token?: string;
};

/** Register, replace, toggle, or run. */
export const POST = withWorkspaceRoute<PostBody>({ ...GUARDS, target: "body" }, async (route) => {
  const { body } = route;
  const ctx = await openContext(route);

  switch (body.action) {
    case "register": {
      const result = await setRegistration(
        ctx.ref,
        ctx.isPrivate,
        body.projectUrl ?? "",
        body.token ?? "",
        ctx.repoId,
      );
      if (!result.ok) {
        return Response.json({ error: result.problem }, { status: 400 });
      }
      return Response.json({ ok: true }, { headers: { "Cache-Control": "no-store" } });
    }
    case "enable":
    case "disable": {
      const found = await setEnabled(ctx.ref, body.action === "enable");
      if (!found) return Response.json({ error: "not-registered" }, { status: 404 });
      return Response.json({ ok: true });
    }
    case "run":
      return runToday(ctx);
    default:
      return Response.json({ error: "Unknown action" }, { status: 400 });
  }
});

/** Unregister. */
export const DELETE = withWorkspaceRoute({ ...GUARDS, target: "query" }, async (route) => {
  const ctx = await openContext(route);
  await clearRegistration(ctx.ref, ctx.repoId);
  return Response.json({ ok: true });
});

async function runToday(ctx: Context): Promise<Response> {
  const credentials = await getTransferCredentials(ctx.ref, ctx.repoId);
  if (!credentials) return Response.json({ error: "not-registered" }, { status: 404 });

  const now = new Date();

  // Registering is refused on a public repository, but a repository can be
  // made public afterwards — on GitHub, where this app is not asked. The
  // sealed token is then readable by anyone who can read the notes, so the
  // copy stops and says so rather than carrying on as if nothing changed.
  // Only rotating the token at GitLab actually fixes it; the history keeps
  // the ciphertext whatever happens next.
  if (!ctx.isPrivate) {
    await recordRun(ctx.repoId, {
      lastFailure: { reason: "repo-went-public", detail: "", at: now.toISOString() },
    });
    return Response.json({ ok: false, reason: "repo-went-public" });
  }

  // The head the copy is made from, read the same way every other route reads
  // it: through the App's own access check, so a revoked install fails here
  // rather than halfway through a transfer.
  let headSha: string;
  try {
    const res = await fetch(`${GITHUB_API_URL}/repos/${ctx.fullName}/commits/${ctx.branch}`, {
      headers: {
        Authorization: `Bearer ${ctx.token}`,
        Accept: "application/vnd.github+json",
        "User-Agent": BRAND.userAgent,
      },
      cache: "no-store",
    });
    if (!res.ok) {
      const reason = classifyGithubFailure(res.status);
      await recordRun(ctx.repoId, {
        lastFailure: { reason, detail: `GitHub ${res.status}`, at: now.toISOString() },
      });
      return Response.json({ ok: false, reason }, { status: 200 });
    }
    headSha = ((await res.json()) as { sha: string }).sha;
  } catch (error) {
    const detail = redact(error instanceof Error ? error.message : String(error), [ctx.token]);
    await recordRun(ctx.repoId, {
      lastFailure: { reason: "unknown", detail, at: now.toISOString() },
    });
    return Response.json({ ok: false, reason: "unknown" }, { status: 200 });
  }

  const decision = decideRun({
    state: credentials.state,
    githubBacked: true,
    headSha,
    now,
    capable: true,
  });
  if (!decision.run) {
    return Response.json({ ok: true, skipped: decision.reason });
  }

  if (!withinSizeLimit(ctx.sizeKiB)) {
    await recordRun(ctx.repoId, {
      lastFailure: { reason: "too-large", detail: "", at: now.toISOString() },
    });
    return Response.json({ ok: false, reason: "too-large" });
  }

  const lock = `${ctx.repoId}`;
  if (running.has(lock) || running.size >= MAX_CONCURRENT) {
    return Response.json({ ok: true, skipped: "busy" });
  }
  running.add(lock);
  try {
    const day = jstDay(now);
    const result = await runTransfer({
      sourceGitUrl: ctx.cloneUrl,
      sourceToken: ctx.token,
      project: credentials.project,
      gitlabToken: credentials.token,
      branch: ctx.branch,
      day,
      limits: LIMITS,
    });

    ctx.audit({
      ...auditFields({
        ok: result.ok,
        gitlabProjectId: credentials.project.projectId,
        sourceSha: result.ok ? result.sourceSha : headSha,
        backupSha: result.ok ? result.backupSha : undefined,
      }),
    });

    if (!result.ok) {
      await recordRun(ctx.repoId, {
        lastFailure: {
          reason: result.reason,
          detail: redact(result.detail, [credentials.token, ctx.token]),
          at: now.toISOString(),
        },
      });
      return Response.json({ ok: false, reason: result.reason });
    }

    await recordRun(ctx.repoId, {
      lastSuccessAt: now.toISOString(),
      lastSuccessDay: day,
      lastSourceSha: result.sourceSha,
      lastBackupSha: result.backupSha,
      lastFailure: undefined,
    });
    return Response.json({ ok: true, day, sha: result.sourceSha });
  } finally {
    running.delete(lock);
  }
}
