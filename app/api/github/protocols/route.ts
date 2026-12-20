import type { NextRequest } from "next/server";

import { githubErrorResponse } from "@/lib/github/errors";
import { withGithubTrace } from "@/lib/github/trace";
import { githubProtocolStore } from "@/lib/protocols/github-store";
import { protocolPath, type ProtocolInput } from "@/lib/protocols/model";
import {
  createProtocol,
  deleteProtocol,
  filterProtocols,
  getProtocol,
  loadProtocols,
  protocolHistory,
  ProtocolError,
  updateProtocol,
} from "@/lib/protocols/service";
import { computeMetadata } from "@/lib/protocols/model";
import { withWorkspaceRoute } from "@/lib/security/route";

/**
 * The protocol screens' API in a GitHub workspace. Every change goes through
 * lib/protocols/service.ts — the same functions the MCP tools call — so the
 * checks, the version guard and the metadata are the same whichever side
 * made the change.
 */

const WRITE_GUARDS = {
  access: "write",
  target: "body",
  // Shares the per-user write budget with notes (/api/github/file, batch).
  rateLimit: { prefix: "write", limit: 30, windowMs: 60_000 },
} as const;

function errorResponse(error: unknown): Response {
  if (error instanceof ProtocolError) {
    return Response.json(
      {
        error: error.message,
        code: error.code,
        fields: error.fields,
        ...(error.currentVersion !== undefined ? { current_version: error.currentVersion } : {}),
      },
      { status: error.status },
    );
  }
  return githubErrorResponse(error);
}

export async function GET(request: NextRequest) {
  return withGithubTrace("api:protocols.GET", () => handleGet(request));
}

const handleGet = withWorkspaceRoute(
  { access: "read", target: "query" },
  async ({ token, searchParams, owner, repo, branch }) => {
    const store = githubProtocolStore(token, owner, repo, branch);
    try {
      const id = searchParams.get("id");
      if (id !== null) {
        const protocol = await getProtocol(store, id);
        const history = searchParams.get("history") === "1" ? await protocolHistory(store, id) : undefined;
        return Response.json({ protocol, ...(history !== undefined ? { history } : {}) });
      }
      const loaded = await loadProtocols(store);
      const protocols = filterProtocols(loaded.protocols, {
        type: searchParams.get("type") ?? undefined,
        status: searchParams.get("status") ?? undefined,
        scope: searchParams.get("scope") ?? undefined,
        query: searchParams.get("q") ?? undefined,
      });
      return Response.json({ protocols, metadata: await computeMetadata(loaded.protocols, loaded.broken) });
    } catch (e) {
      return errorResponse(e);
    }
  },
);

type CreateBody = { owner?: string; repo?: string; branch?: string; protocol?: ProtocolInput };

export const POST = withWorkspaceRoute<CreateBody>(WRITE_GUARDS, async ({ token, body, owner, repo, branch, audit }) => {
  try {
    const res = await createProtocol(githubProtocolStore(token, owner, repo, branch), body.protocol ?? {});
    audit({ op: "put", branch, path: protocolPath(res.protocol.id), before_sha: null, commit_sha: res.commitSha });
    return Response.json(res, { status: 201 });
  } catch (e) {
    return errorResponse(e);
  }
});

type UpdateBody = {
  owner?: string;
  repo?: string;
  branch?: string;
  id?: unknown;
  changes?: ProtocolInput;
  expected_version?: unknown;
};

export const PATCH = withWorkspaceRoute<UpdateBody>(WRITE_GUARDS, async ({ token, body, owner, repo, branch, audit }) => {
  try {
    const res = await updateProtocol(
      githubProtocolStore(token, owner, repo, branch),
      body.id,
      body.changes ?? {},
      body.expected_version,
    );
    if (res.changed) audit({ op: "put", branch, path: protocolPath(res.protocol.id), commit_sha: res.commitSha });
    return Response.json(res);
  } catch (e) {
    return errorResponse(e);
  }
});

type DeleteBody = { owner?: string; repo?: string; branch?: string; id?: unknown; expected_version?: unknown };

export const DELETE = withWorkspaceRoute<DeleteBody>(WRITE_GUARDS, async ({ token, body, owner, repo, branch, audit }) => {
  try {
    const res = await deleteProtocol(githubProtocolStore(token, owner, repo, branch), body.id, body.expected_version);
    audit({ op: "delete", branch, path: protocolPath(res.id), commit_sha: res.commitSha });
    return Response.json(res);
  } catch (e) {
    return errorResponse(e);
  }
});
