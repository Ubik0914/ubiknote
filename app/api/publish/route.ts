import { applyRule, isCovered, type PublishConfig } from "@/lib/publish/publish";
import { listPages, publishAvailable, readConfig, writeConfig } from "@/lib/publish/publish-store";
import { syncPublished } from "@/lib/publish/publish-sync";
import { githubErrorResponse } from "@/lib/github/errors";
import { safeRepoPath } from "@/lib/workspace/path";
import { withWorkspaceRoute } from "@/lib/security/route";

// Publishing notes as public pages (#867): the rules, and copying notes into
// the store the public pages read (lib/publish/). Only someone who may write
// to the repository changes what it publishes.
//
// GET  ?owner&repo                → { available, config, pages }
// POST { owner, repo, branch, action }
//   action "rule"     + kind ("note" | "folder"), path, on   → change a rule, copy or remove
//   action "settings" + indexable                             → search engines on/off
//   action "refresh"  + paths                                 → re-copy notes a write touched
//   action "sync"                                             → make the copies match the rules

type Body = {
  owner?: string;
  repo?: string;
  branch?: string;
  action?: string;
  kind?: string;
  path?: string;
  on?: boolean;
  indexable?: boolean;
  paths?: unknown;
};

const GUARDS = {
  access: "write",
  rateLimit: { prefix: "publish", limit: 60, windowMs: 60_000 },
  // Publishing changes nothing in the repository, so a protected branch does
  // not stand in its way.
  branchWritable: false,
} as const;

function unavailable(): Response {
  return Response.json(
    { error: "Publishing needs a shared store on this server (UPSTASH_REDIS_REST_URL / _TOKEN)." },
    { status: 503 },
  );
}

export const GET = withWorkspaceRoute({ ...GUARDS, target: "query" }, async ({ owner, repo }) => {
  if (!publishAvailable()) return Response.json({ available: false, config: null, pages: [] });
  const [config, pages] = await Promise.all([readConfig(owner, repo), listPages(owner, repo)]);
  return Response.json({ available: true, config, pages });
});

export const POST = withWorkspaceRoute<Body>({ ...GUARDS, target: "body" }, async ({ token, body, owner, repo, meta, audit }) => {
  if (!publishAvailable()) return unavailable();
  const current = await readConfig(owner, repo);
  const branch = (typeof body.branch === "string" && body.branch) || current.branch || meta?.default_branch || "main";

  try {
    switch (body.action) {
      case "rule": {
        const kind = body.kind === "folder" ? "folder" : body.kind === "note" ? "note" : null;
        const raw = typeof body.path === "string" ? body.path : null;
        const path = raw === "" && kind === "folder" ? "" : raw ? safeRepoPath(raw) : null;
        if (!kind || path === null || typeof body.on !== "boolean") {
          return Response.json({ error: "kind, path and on are required" }, { status: 400 });
        }
        if (kind === "note" && !/\.(md|markdown)$/i.test(path)) {
          return Response.json({ error: "Only notes can be published" }, { status: 400 });
        }
        // The rules follow one branch; publishing from another moves them.
        const next: PublishConfig = { ...applyRule(current, kind, path, body.on), branch };
        await writeConfig(owner, repo, next);
        const result = await syncPublished(token, owner, repo, next, "all");
        audit({ op: body.on ? "publish" : "unpublish", branch, path: path || "/", kind });
        return Response.json({ config: next, ...result });
      }
      case "settings": {
        if (typeof body.indexable !== "boolean") return Response.json({ error: "indexable is required" }, { status: 400 });
        const next = { ...current, indexable: body.indexable, branch: current.branch || branch };
        await writeConfig(owner, repo, next);
        return Response.json({ config: next, pages: await listPages(owner, repo) });
      }
      case "refresh": {
        const paths = Array.isArray(body.paths)
          ? body.paths.filter((p): p is string => typeof p === "string").map((p) => safeRepoPath(p)).filter((p): p is string => !!p)
          : [];
        if (!paths.length) return Response.json({ error: "paths are required" }, { status: 400 });
        // A save on another branch is not what the pages show.
        if (!current.branch || branch !== current.branch) return Response.json({ config: current, pages: await listPages(owner, repo), copied: 0, removed: 0 });
        const pages = new Set(await listPages(owner, repo));
        const relevant = paths.slice(0, 200).filter((p) => pages.has(p) || isCovered(current, p));
        if (!relevant.length) return Response.json({ config: current, pages: [...pages].sort(), copied: 0, removed: 0 });
        const result = await syncPublished(token, owner, repo, current, relevant);
        return Response.json({ config: current, ...result });
      }
      case "sync": {
        if (!current.branch) return Response.json({ config: current, pages: [], copied: 0, removed: 0 });
        const result = await syncPublished(token, owner, repo, current, "all");
        return Response.json({ config: current, ...result });
      }
      default:
        return Response.json({ error: "Unknown action" }, { status: 400 });
    }
  } catch (error) {
    return githubErrorResponse(error);
  }
});
