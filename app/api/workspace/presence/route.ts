import { withWorkspaceRoute } from "@/lib/security/route";
import { parseReport, type PresenceEntry } from "@/lib/workspace/presence";
import { recordPresence } from "@/lib/workspace/presence-store";

// Who else has a note of this repository open (lib/workspace/presence.ts).
//
// POST { owner, repo, client, path, state, sha } records this tab's report
// and answers with every report on the repository that still counts;
// POST { …, leave: true } removes it (the tab closed or left the note).
//
// Only people who can write take part. A public repository can be read by
// anyone signed in, and a reader's GitHub login is nobody's business, nor
// should a stranger reading a public notes repository see who is writing in
// it. So a read-only viewer is neither recorded nor answered: the reply is an
// empty list, and the note simply shows nobody.
//
// The login comes from the session, never the body: a report can only ever
// say "I am here", not "somebody else is".

const HEARTBEATS_PER_MINUTE = 30;

export const POST = withWorkspaceRoute(
  {
    access: "read",
    target: "body",
    rateLimit: { prefix: "presence", limit: HEARTBEATS_PER_MINUTE, windowMs: 60_000 },
  },
  async ({ body, jwt, owner, repo, mode }) => {
    const login = jwt.githubLogin;
    if (mode !== "readwrite" || !login) return Response.json({ others: [] });

    const report = parseReport(body);
    if (!report) return Response.json({ error: "Invalid presence report" }, { status: 400 });

    const leave = (body as { leave?: unknown }).leave === true;
    const now = Date.now();
    const entry: PresenceEntry | null = leave ? null : { ...report, login, at: now };
    const all = await recordPresence(owner, repo, login, report.client, entry, now);
    // The caller's own tab is left out; its other tabs are not, so a save in
    // one window is news to the other (lib/workspace/presence.ts).
    const others = all.filter((e) => e.client !== report.client);
    return Response.json({ others, now }, { headers: { "Cache-Control": "no-store" } });
  },
);
