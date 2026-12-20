import { withWorkspaceRoute } from "@/lib/security/route";
import { parseCollabRequest, POLL_ACTIVE_MS } from "@/lib/workspace/collab";
import { collabExchange } from "@/lib/workspace/collab-store";

// The relay for real-time co-editing (lib/workspace/collab.ts).
//
// POST { owner, repo, client, path, sha, since, update?, seed?, awareness?,
// committed?, leave? } records what the tab sends and answers with the
// document changes and cursors it has not seen.
//
// Only people who can write take part, as with presence: a read-only viewer
// gets nothing back and can put nothing in, so a public repository's readers
// neither see who is writing nor touch the shared document. What anyone can
// send is a CRDT update to a note they could have saved anyway; the commit
// that makes it the note is still theirs or a collaborator's ordinary,
// SHA-guarded save.

/** A poll every POLL_ACTIVE_MS, with room for flushes and a second tab or two. */
const REQUESTS_PER_MINUTE = Math.ceil((60_000 / POLL_ACTIVE_MS) * 3);

export const POST = withWorkspaceRoute(
  {
    access: "read",
    target: "body",
    rateLimit: { prefix: "collab", limit: REQUESTS_PER_MINUTE, windowMs: 60_000 },
  },
  async ({ body, jwt, owner, repo, mode }) => {
    if (mode !== "readwrite" || !jwt.githubLogin) {
      return Response.json({ error: "Co-editing needs write access" }, { status: 403 });
    }
    const req = parseCollabRequest(body);
    if (!req) return Response.json({ error: "Invalid co-editing request" }, { status: 400 });
    try {
      const out = await collabExchange(owner, repo, req);
      return Response.json(out, { headers: { "Cache-Control": "no-store" } });
    } catch {
      // The shared store is out of reach. The client stops co-editing and
      // goes on saving the ordinary way.
      return Response.json({ error: "Co-editing is unavailable" }, { status: 503 });
    }
  },
);
