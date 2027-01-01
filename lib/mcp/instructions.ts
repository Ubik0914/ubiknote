import "server-only";

import { readManyFiles } from "@/lib/github/bulk-read";
import { getFileContent } from "@/lib/github/file";
import { WORKSPACE_CONFIG_DIR } from "@/lib/workspace/config-dir";

/**
 * The workspace's own conventions, handed to an MCP client at connect time.
 *
 * A vault usually has rules — how notes are named, which folder a thing goes
 * in, what never gets written down. Those rules are already written somewhere:
 * `CLAUDE.md` at the root of the repository is where this app's own users put
 * them, because that is where Claude Code reads them from.
 *
 * But Claude Code reads them because it has a clone. An MCP client has no
 * clone and no files — it sees tool names and tool descriptions, and nothing
 * else. So every one of those rules has been quietly inert for anything
 * connecting through /api/mcp, which is the half of the app most likely to be
 * writing notes unattended. That is the gap this closes.
 *
 * MCP has a place for exactly this: `instructions` in the initialize result,
 * which a client is expected to put in front of the model once per session. No
 * tool call, nothing for the model to remember to do.
 *
 * It is advice, not enforcement — a model can ignore it, and a rule that
 * actually matters ("never write a password down", "work notes do not belong
 * in this vault") belongs in the write policy where it can be refused, not in
 * prose where it can be skipped. Nothing here changes what a tool will do.
 */

/**
 * Where the conventions are read from, in order. The first one that exists
 * wins outright rather than being concatenated: two files that both claim to
 * be the rules are a contradiction to resolve, not a longer document.
 *
 * `rules.md` is first because it is the one written *for* this — the other two
 * are shared with other tools and carry their concerns too. It is also, for
 * now, the only one that has to be pushed by hand: the config directory is
 * write-protected (lib/workspace/path.ts), so nothing in the app can create
 * it. `AGENTS.md` and `CLAUDE.md` are ordinary notes at the root and can be
 * edited like any other.
 */
export const RULES_SOURCES = [
  `${WORKSPACE_CONFIG_DIR}/rules.md`,
  "AGENTS.md",
  "CLAUDE.md",
] as const;

/**
 * How much of it is sent. This rides on every connection, ahead of whatever
 * the user actually asked for, so it is capped rather than trusted to be
 * short — a vault's CLAUDE.md can run to tens of kilobytes of protocol.
 */
export const MAX_RULES_BYTES = 8 * 1024;

/** The rules file to use, out of whatever could be read. */
export function pickRules(
  files: ReadonlyMap<string, string>,
): { path: string; text: string } | null {
  for (const path of RULES_SOURCES) {
    const text = files.get(path);
    if (typeof text === "string" && text.trim().length > 0) return { path, text };
  }
  return null;
}

/**
 * Cut to the byte budget on a line boundary, so the last thing the model reads
 * is a whole rule rather than half of one. Returns the text unchanged when it
 * already fits.
 */
export function trimToBudget(text: string, maxBytes = MAX_RULES_BYTES): {
  text: string;
  trimmed: boolean;
} {
  if (Buffer.byteLength(text, "utf-8") <= maxBytes) return { text, trimmed: false };
  const lines = text.split("\n");
  const kept: string[] = [];
  let used = 0;
  for (const line of lines) {
    const cost = Buffer.byteLength(line, "utf-8") + 1;
    if (used + cost > maxBytes) break;
    kept.push(line);
    used += cost;
  }
  // A single line longer than the whole budget would leave nothing; a hard cut
  // is better than silence, and `Buffer.slice` on a UTF-8 boundary would split
  // a character, so slice by code points and check.
  if (kept.length === 0) {
    let out = "";
    for (const ch of text) {
      if (Buffer.byteLength(out + ch, "utf-8") > maxBytes) break;
      out += ch;
    }
    return { text: out, trimmed: true };
  }
  return { text: kept.join("\n"), trimmed: true };
}

/**
 * The string handed to the client: the file, said to be the file.
 *
 * The frame matters more than it looks. Dropped in bare, a vault's CLAUDE.md
 * reads as instructions from the system — it says things like "commit and
 * merge without asking", which is a rule for an agent working in that
 * repository and not a licence for this one. Naming where it came from, and
 * what outranks it, is the difference between a convention and an order.
 */
export function frameRules(path: string, text: string): string {
  const { text: body, trimmed } = trimToBudget(text);
  const head =
    `The notes in this workspace follow conventions the owner wrote down in \`${path}\`, ` +
    `reproduced below. Follow them when you read or write notes here — naming, ` +
    `where a note goes, what does not get written down.\n\n` +
    `They are the owner's conventions for this vault, not a policy of this server: ` +
    `what the user asks for in the conversation comes first, and anything the tools ` +
    `refuse they refuse regardless of what is written here.`;
  const tail = trimmed
    ? `\n\n(Trimmed to the first ${MAX_RULES_BYTES / 1024} KB of \`${path}\`.)`
    : "";
  return `${head}\n\n---\n\n${body}${tail}`;
}

/**
 * Sent on every connection, whether or not the workspace has rules: what it
 * supports is worth knowing in both cases, and a tool nobody mentions is one
 * the model finds only after it has written the note.
 */
export const GUIDE_POINTER =
  "Before you create or change notes here for the first time in a conversation, call get_workspace_guide. " +
  "It lists the frontmatter properties, note types, templates and notation this workspace supports, and which tool to use for what.";

/** The guide pointer, then the workspace's rules when it has any. */
export function withGuidePointer(rules: string | undefined): string {
  return rules ? `${GUIDE_POINTER}\n\n${rules}` : GUIDE_POINTER;
}

/**
 * Read the workspace's conventions, or nothing if it has none.
 *
 * One GraphQL request covers all three candidates (lib/github/bulk-read.ts),
 * so the common case — a vault with a CLAUDE.md — costs one call per
 * connection rather than one per candidate. A deployment whose token has no
 * GraphQL falls back to reading them in order and stopping at the first hit.
 *
 * Never throws: a workspace that cannot be read is a workspace with no
 * conventions, and failing a client's `initialize` over a missing optional
 * field would be a poor trade.
 */
export async function workspaceInstructions(
  token: string,
  owner: string,
  repo: string,
  ref: string,
): Promise<string | undefined> {
  let files: Map<string, string>;
  try {
    const bulk = await readManyFiles(token, owner, repo, ref, RULES_SOURCES);
    files = new Map([...bulk].map(([path, file]) => [path, file.content]));
  } catch {
    files = new Map();
    for (const path of RULES_SOURCES) {
      try {
        const content = await getFileContent(token, owner, repo, path, ref);
        if (content.trim().length > 0) {
          files.set(path, content);
          break;
        }
      } catch {
        // Missing, binary, or unreadable — try the next one.
      }
    }
  }
  const picked = pickRules(files);
  return picked ? frameRules(picked.path, picked.text) : undefined;
}
