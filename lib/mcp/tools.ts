import "server-only";

import {
  commitBatch,
  BatchConflictError,
  BatchStaleError,
  type BatchOp,
} from "@/lib/github/batch";
import { gitBlobSha } from "@/lib/github/blob-sha";
import { readManyFiles } from "@/lib/github/bulk-read";
import { getFileContent, getFileSha, getFileWithSha, putBinaryFile } from "@/lib/github/file";
import { recentCommitsForPath } from "@/lib/github/history";
import { revertCommit } from "@/lib/github/revert";
import { getTree } from "@/lib/github/tree";
import { articleMarkdown } from "@/lib/markdown/article";
import { extractArticle } from "@/lib/markdown/article-extract";
import { readFrontmatterKey, setFrontmatterKey } from "@/lib/markdown/frontmatter-key";
import { fetchPublicHtml, fetchPublicImage } from "@/lib/net/fetch-page";
import { DEFAULT_SETTINGS, parseSettings, type AppSettings } from "@/lib/axisnote/config";
import { configPathCandidates } from "@/lib/workspace/config-dir";
import { normalizeFolder, resolveFolder } from "@/lib/workspace/folders";
import {
  extensionOf,
  hasUploadImageExtension,
  imageNameFromUrl,
  sameImageType,
  sniffImageExtension,
} from "@/lib/workspace/image-bytes";
import {
  dirName,
  isMarkdown,
  isProtectedPath,
  safeRepoPath,
  uniqueAttachmentName,
} from "@/lib/workspace/path";
import { backlinksIn, formatBacklinks, type Backlink } from "@/lib/workspace/backlinks";
import {
  buildPattern,
  formatChanges,
  replaceInNote,
  underFolder,
  type NoteChange,
} from "@/lib/workspace/replace-in-notes";
import {
  fieldCounts,
  isEmptyQuery,
  matchesMetaQuery,
  mergeMeta,
  META_FILE,
  parseMeta,
  pruneMeta,
  relatedFrom,
  serializeMeta,
  staleNotes,
  tagCounts,
  type MetaQuery,
  type MetaUpdate,
  type WorkspaceMeta,
} from "@/lib/workspace/note-meta";
import { noteTypes, typeSeed } from "@/lib/workspace/note-types";
import { extractTags } from "@/lib/workspace/tags";
import { isTemplatePath } from "@/lib/workspace/templates";
import { workspaceGuide, type GuideType } from "@/lib/workspace/workspace-guide";
import { scanWorkspaceTasks } from "@/lib/workspace/task-scan";
import { toggleTaskLine } from "@/lib/workspace/tasks";
import {
  formatMatches,
  matchNote,
  parseQuery,
  type NoteMatch,
} from "@/lib/workspace/search-notes";
import { auditLog, type OutboundFetchAuditEntry } from "@/lib/security/audit";
import { enforceRateLimit } from "@/lib/security/rate-limit";
import { checkBranchWritable, checkRepoConnected } from "@/lib/security/repo-access";
import { withGuidePointer, workspaceInstructions } from "@/lib/mcp/instructions";
import {
  listProtocolResources,
  protocolInstructions,
  protocolResourceTemplates,
  PROTOCOL_TOOL_NAMES,
  PROTOCOL_TOOLS,
  readProtocolResource,
  runProtocolTool,
  type ProtocolToolContext,
} from "@/lib/mcp/protocols";
import type { ResourceProvider } from "@/lib/mcp/rpc";
import type { AccessGrant } from "@/lib/oauth/tokens";
import { BRAND } from "@/lib/branding";

/**
 * The tool surface an MCP connector gets: the same narrow operations the
 * in-app agent and the import dialog have, implemented server-side against the
 * same lib/github/* and lib/net/* helpers every route in this app already uses.
 *
 * That sameness is the security story. A connector is not given a shell, a
 * GitHub token, or a path to the repo — it is another authenticated caller of
 * an operation set that was already audited: Markdown only, protected paths
 * excluded, the repo allowlist enforced per call, one audit line per written
 * path. Nothing here re-implements a guard, so nothing here can forget one.
 *
 * `fetch_page` is the one tool that is not about the workspace, and the only
 * one that reaches outside it. It exists because clipping a page is most of
 * what people do with a connected notes workspace, and doing it from the
 * client's own fetcher would mean the note's text never passing this app's
 * extraction at all. It goes through lib/net/fetch-page.ts — public http(s)
 * only, every resolved address checked, redirects re-checked per hop, capped
 * and timed out — which is the same fence, in the same module, that the
 * in-app URL import has always used. It is rate limited per connected account
 * and every call is audited, refusals included.
 */

/** Same budget the in-app import route gives a signed-in person. */
const FETCH_RATE_LIMIT = 10;
const FETCH_RATE_WINDOW_MS = 60_000;
// An article is bigger than a `<head>`, and a connector waiting on a clip can
// afford to wait — the same two departures from the defaults the import route
// makes, for the same reasons.
const FETCH_MAX_BYTES = 1_500 * 1024;
const FETCH_TIMEOUT_MS = 12_000;

/**
 * Bounds on saving an image.
 *
 * The size is the one the in-app upload route already enforces
 * (app/api/github/upload): generous for a screenshot, small enough that a
 * commit stays a commit. A picture is heavier than an article and worth
 * waiting a little longer for, so the clock runs further than a page fetch's.
 */
const IMAGE_MAX_BYTES = 10 * 1024 * 1024;
const IMAGE_TIMEOUT_MS = 20_000;

/**
 * Searching reads notes, so it fans one tool call out into many GitHub calls —
 * the same amplification the search-index and tasks routes are bounded for
 * (VAULT-007). The caps mirror theirs: a ceiling on notes read, a ceiling on
 * how much of each is looked at, and a few reads in flight at a time.
 */
const SEARCH_MAX_FILES = 400;
const SEARCH_MAX_RESULTS = 30;
const SEARCH_CONCURRENCY = 8;

/**
 * Bounds on a workspace-wide find/replace.
 *
 * It reads under the same ceiling searching does, because it is the same fan-out
 * from one call. The cap on how many notes one call may *change* is separate and
 * deliberately lower than what a commit could carry: a conversion that rewrites
 * two hundred notes is either exactly what was asked for or a pattern that was
 * meant to be narrower, and the second is worth one refusal to find out. Saying
 * so costs a dry run; getting it wrong costs a commit over the whole vault.
 */
const REPLACE_MAX_FILES = SEARCH_MAX_FILES;
const REPLACE_MAX_CHANGES = 200;
/**
 * A regular expression comes from the caller, and the one failure mode that is
 * not theirs to notice is a pattern that takes exponential time on some note in
 * the middle of the vault. Length is a blunt guard, but a pattern that long is
 * already the wrong shape for this tool.
 */
const REPLACE_MAX_PATTERN = 500;

/**
 * Bounds on the note metadata tools (lib/workspace/note-meta.ts).
 *
 * Reading notes to refresh the cache is the same fan-out searching is, so it
 * borrows the same ceiling; the batch read goes fifty blobs to a request, the
 * way the search index's does. What one call may *change* is the batch cap,
 * since tagging is a write over many notes at once.
 */
const META_READ_BATCH = 50;

/**
 * Bounds on what the guide reads to say which keys a type's notes use. A few
 * notes of a kind show its keys as well as all of them would.
 */
const GUIDE_NOTES_PER_TYPE = 10;
const GUIDE_MAX_NOTES = 200;

export type ToolContext = {
  grant: AccessGrant;
  ip: string | null;
  userAgent: string | null;
};

export type ToolResult = { ok: boolean; text: string };

export const MCP_TOOLS = [
  {
    name: "get_workspace_guide",
    description:
      "How to write notes in this workspace: the frontmatter properties and the values each takes, the note types with the keys, statuses, folder and template each uses, the tags in use, the Markdown notation the app draws, and which tool to use for what. Generated from the workspace's current settings and notes. Call this once before you first create or change notes in a conversation. It changes nothing. The owner's own rules are in get_workspace_protocol.",
    inputSchema: { type: "object" as const, properties: {} },
  },
  {
    name: "list_notes",
    description:
      "List every Markdown note path in the connected workspace. Call this first to see what exists before reading or editing anything.",
    inputSchema: { type: "object" as const, properties: {} },
  },
  {
    name: "search_notes",
    description:
      "Find notes by their text. Returns the matching notes with the lines that matched and their line numbers, so you can tell which one you want before reading it. Prefer this over listing every note and reading them: it is one call, and it does not put the workspace through your context. Every word in the query must appear somewhere in a note — in its path or its body, not necessarily on the same line. Wrap words in double quotes to require them together as a phrase.",
    inputSchema: {
      type: "object" as const,
      properties: {
        query: {
          type: "string",
          description: 'Words to look for, e.g. auth token, or "release checklist" as a phrase.',
        },
      },
      required: ["query"],
    },
  },
  {
    name: "read_note",
    description:
      "Read one note by its workspace-relative path. The reply is the note's raw Markdown, preceded by a single bracketed line giving its version. That line is not part of the note — do not copy it into anything you write back. Pass the version to write_note as expected_sha so your edit is refused rather than silently overwriting a change somebody made while you were working.",
    inputSchema: {
      type: "object" as const,
      properties: {
        path: { type: "string", description: 'Workspace-relative path, e.g. "folder/Note.md"' },
      },
      required: ["path"],
    },
  },
  {
    name: "write_note",
    description:
      "Create or overwrite one Markdown note with the given content. The path must end in .md. To edit an existing note, read it first and pass the version read_note gave you as expected_sha: the write is then refused if the note changed in the meantime, instead of replacing work you never saw. Without expected_sha this replaces whatever is there. To add to the end of a note, use append_note — it needs no version and does not send the whole note back. To change only the `---` block at the top, use set_note_meta, which leaves the body alone; get_workspace_guide lists the fields and notation this workspace uses. A note written to `.workspace-md/template/<name>.md` becomes a template: the app offers it under the + button as a way to start a new note, and `{{date}}`, `{{time}}`, `{{datetime}}` (each taking a format, e.g. `{{date:YYYY/MM}}`) and `{{folder}}` in its text are filled in when one is started from it. Nothing else under `.workspace-md/` can be written — that is the app's own configuration.",
    inputSchema: {
      type: "object" as const,
      properties: {
        path: { type: "string" },
        content: { type: "string" },
        expected_sha: {
          type: "string",
          description:
            "The version read_note reported for this note. Omit only when creating a note, or when you mean to replace it regardless of what it says now.",
        },
      },
      required: ["path", "content"],
    },
  },
  {
    name: "append_note",
    description:
      "Add text to the end of a note, creating it if it isn't there. Prefer this over read_note + write_note whenever you are adding rather than rewriting — a daily log, a running list, a captured thought. It does not send the note's existing text back and forth, and it cannot lose a change somebody made while you were working. A blank line is inserted between what was there and what you add unless you ask otherwise.",
    inputSchema: {
      type: "object" as const,
      properties: {
        path: { type: "string" },
        content: { type: "string", description: "The text to add at the end." },
        separator: {
          type: "string",
          description:
            'What goes between the existing note and the new text. Defaults to a blank line ("\\n\\n"). Pass "\\n" to put the text on the next line instead.',
        },
      },
      required: ["path", "content"],
    },
  },
  {
    name: "list_tasks",
    description:
      "List the workspace's open tasks — the `- [ ] …` lines in its notes — with the note and line each one is on. Only folders opted into task scanning are read, which the workspace owner sets per folder, so an empty result can mean nothing is opted in rather than nothing is outstanding; the reply says which. Pass include_done to see finished ones too.",
    inputSchema: {
      type: "object" as const,
      properties: {
        include_done: {
          type: "boolean",
          description: "Include tasks already ticked off. Defaults to false.",
        },
      },
    },
  },
  {
    name: "complete_task",
    description:
      "Tick off (or un-tick) one task, by the note and line number list_tasks reported. This edits that one line and leaves the rest of the note alone. If the line is not a task any more — the note changed since you listed — nothing is written and it says so.",
    inputSchema: {
      type: "object" as const,
      properties: {
        path: { type: "string" },
        line: { type: "number", description: "1-based line number, as list_tasks reported it." },
        done: { type: "boolean", description: "Defaults to true. Pass false to un-tick." },
      },
      required: ["path", "line"],
    },
  },
  {
    name: "set_note_meta",
    description:
      "Set or clear fields in a note's frontmatter (the `---` block at the top), leaving the note's body and every other field exactly as they are. Use this instead of read_note + write_note whenever you are only changing metadata: it needs no version, cannot lose a body edit somebody made while you were working, and keeps the note's text out of your context. The fields this app itself understands: `title` (the heading shown instead of the file name), `icon` (one emoji, shown beside the title), `color` (the note's colour on the notes board — one of red, orange, yellow, green, teal, blue, purple, pink, brown, gray, and nothing else; an unknown value is ignored), `tags` (a flow list like [alpha, beta]; `#hashtags` in the body count too), `aliases` (a flow list of other names a [[link]] may use), `type` (the kind of note) and `status`. get_workspace_guide lists these with the keys and choices this workspace added. Any other key is written through untouched, since a workspace may carry its own. Clearing the last field removes the block.",
    inputSchema: {
      type: "object" as const,
      properties: {
        path: { type: "string", description: 'Workspace-relative path, e.g. "folder/Note.md"' },
        set: {
          type: "object",
          description:
            'Fields to set, as {"key": "value"}. A list goes in as one line: {"tags": "[alpha, beta]"}.',
          additionalProperties: { type: "string" },
        },
        remove: {
          type: "array",
          description: "Field names to clear.",
          items: { type: "string" },
        },
      },
      required: ["path"],
    },
  },
  {
    name: "move_note",
    description: "Move or rename one note, keeping its content.",
    inputSchema: {
      type: "object" as const,
      properties: { from: { type: "string" }, to: { type: "string" } },
      required: ["from", "to"],
    },
  },
  {
    name: "replace_in_notes",
    description:
      "Find and replace across many notes at once, server-side, landing as one commit. This is the tool for a conversion that touches the whole workspace — renaming a tag, moving from one link syntax to another, fixing a heading style, swapping a property name. Reading every note and rewriting each one costs a GitHub call per note per round and a commit per batch, which is what runs a workspace into its API rate limit; this reads each note once, here, and writes every changed one in a single commit, with nothing passing through the conversation. Start with dry_run to see what it would touch. `find` is plain text unless `regex` is true, in which case it is a JavaScript regular expression applied with the global and multiline flags and `replace` may use $1 backreferences. Narrow with `under` or `paths` when the change belongs to one folder.",
    inputSchema: {
      type: "object" as const,
      properties: {
        find: { type: "string", description: "The text (or pattern) to look for." },
        replace: {
          type: "string",
          description: "What to put in its place. An empty string deletes the match.",
        },
        regex: {
          type: "boolean",
          description:
            "Treat `find` as a JavaScript regular expression (global, multiline). Default false.",
        },
        under: {
          type: "string",
          description: "Only notes under this folder. Omit for the whole workspace.",
        },
        paths: {
          type: "array",
          items: { type: "string" },
          description: "Only these notes. Takes precedence over `under`.",
        },
        dry_run: {
          type: "boolean",
          description:
            "Report what would change without committing anything. Default false.",
        },
        message: {
          type: "string",
          description: "What this change is, for the workspace history. One line.",
        },
      },
      required: ["find", "replace"],
    },
  },
  {
    name: "edit_notes",
    description:
      "Make several changes to the workspace in one commit: create or overwrite notes, add to the end of them, move them, delete them. Prefer this over calling the single-note tools in a row when the changes belong together — reorganising a folder, splitting one note into several, filing a batch of clippings. They land together or not at all, and the workspace history gets one entry describing the change rather than one per file. A `write` here replaces the whole note, frontmatter included: to change only the `---` block at the top, use set_note_meta instead.",
    inputSchema: {
      type: "object" as const,
      properties: {
        message: {
          type: "string",
          description: "What this change is, for the workspace history. One line.",
        },
        edits: {
          type: "array",
          description: "The changes, applied in the order given.",
          items: {
            type: "object" as const,
            properties: {
              action: {
                type: "string",
                enum: ["write", "append", "move", "delete"],
              },
              path: { type: "string", description: "For write, append and delete." },
              content: { type: "string", description: "For write and append." },
              from: { type: "string", description: "For move." },
              to: { type: "string", description: "For move." },
            },
            required: ["action"],
          },
        },
      },
      required: ["edits"],
    },
  },
  {
    name: "delete_note",
    description: "Delete one note.",
    inputSchema: {
      type: "object" as const,
      properties: { path: { type: "string" } },
      required: ["path"],
    },
  },
  {
    name: "backlinks",
    description:
      "Find every note that links to a given note, with the line each link is on. A wiki workspace's value is in how its notes connect, and nothing else here can see that: read_note shows a note's outgoing links, this shows the incoming ones. Links are matched the way the app resolves them, so this is exactly the set a rename would rewrite.",
    inputSchema: {
      type: "object" as const,
      properties: {
        path: { type: "string", description: "The note being linked to." },
      },
      required: ["path"],
    },
  },
  {
    name: "note_history",
    description:
      "List the recent changes to one note — when each landed, who made it, and the message it carries. Use it to see what has happened to a note before changing it, or to find the change you want undone.",
    inputSchema: {
      type: "object" as const,
      properties: {
        path: { type: "string" },
        limit: { type: "number", description: "How many to list. Defaults to 10, at most 30." },
      },
      required: ["path"],
    },
  },
  {
    name: "undo_change",
    description:
      "Undo one change from the workspace's history, by the id note_history reported. It puts every note that change touched back to how it was, as a new change of its own — nothing is erased from the history. Note that a change can touch more than the note you looked it up from, and all of it is undone together; note_history tells you the id, this tells you what it put back. Reach for it when you have just made a mess, including one of your own.",
    inputSchema: {
      type: "object" as const,
      properties: {
        change: { type: "string", description: "The id of the change to undo." },
      },
      required: ["change"],
    },
  },
  {
    name: "fetch_page",
    description:
      "Fetch one public web page and return its article as Markdown: the page's title as a heading, the address it came from, then the text. Use it to clip a page into the workspace — call this, then pass the result to write_note. Public http(s) pages only; it cannot reach private or internal addresses, and it does not read the workspace.",
    inputSchema: {
      type: "object" as const,
      properties: {
        url: { type: "string", description: "Absolute http(s) URL of the page to read." },
      },
      required: ["url"],
    },
  },
  {
    name: "save_image",
    description:
      "Save one image into the workspace as an attachment, from a public http(s) URL or from bytes you already have (Base64). Use it to keep a picture a page showed you, or a file somebody handed you, next to the notes that talk about it. Raster images only — PNG, JPEG, GIF, WebP, AVIF, BMP; what the bytes actually are decides the file's type, not what the address or the name claimed, and SVG is never written. Without a path the image goes to the workspace's attachment folder under a name taken from the address, made unique if something is already called that; pass path to choose both. Pass embed_in with a note's path to have `![[name]]` added to the end of that note, which is the same embed the app writes when you paste a picture into one. The image and the note are two commits, in that order.",
    inputSchema: {
      type: "object" as const,
      properties: {
        url: {
          type: "string",
          description: "Absolute http(s) URL of the image. Use this or content_base64, not both.",
        },
        content_base64: {
          type: "string",
          description:
            "The image's bytes, Base64-encoded. A `data:image/png;base64,` prefix is accepted and stripped.",
        },
        path: {
          type: "string",
          description:
            "Where to write it, with filename and extension, e.g. `assets/diagram.png`. Omit to let the workspace decide. An existing file at this path is never overwritten.",
        },
        embed_in: {
          type: "string",
          description: "A note to add the embed to, e.g. `Projects/Plan.md`.",
        },
      },
    },
  },
  {
    name: "list_meta",
    description:
      "What this workspace says about its own notes: every tag it uses with how many notes carry it, the `type` and `status` values in use, and how many notes have no tags at all. Call this before tagging anything — it is how you use the words this workspace already uses instead of inventing a second spelling for them. Tags live in each note's own frontmatter; this reads them through a cache kept in `.workspace-md/meta.json`, and says how much of that cache is out of date. Pass refresh to bring it up to date first, which reads the notes that changed and writes the result back in one commit.",
    inputSchema: {
      type: "object" as const,
      properties: {
        refresh: {
          type: "boolean",
          description:
            "Read the notes whose cached entry is out of date and commit the refreshed cache. Default false.",
        },
      },
    },
  },
  {
    name: "find_notes",
    description:
      "Find notes by what they are rather than by what they say: tags, `type`, `status`, the folder they are in, whether they are untagged, or what they were marked related to. Use it to work through a vault systematically — every untagged note, everything tagged `project` whose status is `active`, what belongs with this note. For words inside notes use search_notes instead. The answer is paths; read_note opens one. It is correct even when the cache is cold, reading whatever it has to, so a slow answer means list_meta with refresh has not run lately.",
    inputSchema: {
      type: "object" as const,
      properties: {
        tags: {
          type: "array",
          items: { type: "string" },
          description: "Notes carrying all of these tags. Case does not matter.",
        },
        type: { type: "string", description: "The note's `type` frontmatter field." },
        status: { type: "string", description: "The note's `status` frontmatter field." },
        folder: { type: "string", description: "Only notes under this folder." },
        untagged: { type: "boolean", description: "Only notes with no tags at all." },
        related_to: {
          type: "string",
          description:
            "Only notes related to this one, in either direction (see set_meta's `related`).",
        },
      },
    },
  },
  {
    name: "set_meta",
    description:
      "Tag and classify notes — several at once, in one commit. `tags`, `type` and `status` are written into each note's own frontmatter, where the app's search reads them and where they stay if the vault is opened by something else; pass an empty array or an empty string to clear one. `related` is different: it records notes that belong together without a link being written in either of them, and it is kept in `.workspace-md/meta.json` rather than in the note, because it is a reading of the note rather than something its author wrote. Look at list_meta first and reuse the tags that are already in use.",
    inputSchema: {
      type: "object" as const,
      properties: {
        updates: {
          type: "array",
          items: {
            type: "object" as const,
            properties: {
              path: { type: "string" },
              tags: {
                type: "array",
                items: { type: "string" },
                description: "Replaces the note's tags. An empty array removes them.",
              },
              type: { type: "string", description: "Empty string removes the field." },
              status: { type: "string", description: "Empty string removes the field." },
              related: {
                type: "array",
                items: { type: "string" },
                description: "Paths of notes that belong with this one. Replaces what was there.",
              },
            },
            required: ["path"],
          },
        },
        message: {
          type: "string",
          description: "What this change is, for the workspace history. One line.",
        },
      },
      required: ["updates"],
    },
  },
  // Workspace Protocol: the workspace's operating rules (lib/mcp/protocols.ts).
  ...PROTOCOL_TOOLS,
];

/**
 * The content a note ends up with when `addition` is appended to it.
 *
 * `existing` is null for a note that is not there yet. Whitespace the note
 * already ends with is replaced rather than added to, so appending twice does
 * not widen the gap each time and appending to an empty note does not open it
 * with a blank line.
 */
function appended(existing: string | null, addition: string, separator: string): string {
  if (existing === null || existing.trimEnd() === "") return addition;
  return `${existing.replace(/\s+$/, "")}${separator}${addition}`;
}

/**
 * Add text to the end of a note, creating it when it is not there.
 *
 * The note is read here rather than by the model. That is one fewer round
 * trip, it keeps the existing text out of the model's context entirely, and —
 * because the write is guarded by the SHA this read returned — nothing that
 * lands in between is lost: the batch is refused and the model is told to try
 * again. `ifAbsent` keeps the create honest if a note appears in the meantime.
 *
 * Shared with save_image, whose `embed_in` is an append like any other.
 */
async function appendToNote(
  ctx: ToolContext,
  path: string,
  addition: string,
  separator: string,
): Promise<ToolResult> {
  const workspace = await openWorkspace(ctx);
  if (!workspace.ok) return workspace;

  let existing: { content: string; sha: string } | null = null;
  try {
    existing = await getFileWithSha(
      ctx.grant.gh,
      workspace.owner,
      workspace.repo,
      path,
      workspace.branch,
    );
  } catch {
    existing = null;
  }

  const next = appended(existing?.content ?? null, addition, separator);
  return commit(
    ctx,
    [
      existing
        ? { kind: "put", path, content: next, expectedSha: existing.sha }
        : { kind: "put", path, content: next, ifAbsent: true },
    ],
    existing ? `Append to ${path}` : `Create ${path}`,
  );
}

/** The most edits one edit_notes call may carry — the batch route's cap. */
const MAX_EDITS = 50;

/**
 * How a note's version is reported to the model and handed back. One line,
 * labelled, with the app's name on it so it cannot be mistaken for something
 * the note itself says.
 */
function versionLine(sha: string): string {
  return `[axisnote version=${sha} — pass as expected_sha when writing; not part of the note]`;
}

/** Same validation the batch route applies, run early so the model gets a
 * useful message instead of a generic 400 from further down. */
function invalidNotePath(path: unknown): string | null {
  if (typeof path !== "string" || path.trim().length === 0) {
    return "path must be a non-empty string";
  }
  const safe = safeRepoPath(path);
  if (!safe) return `"${path}" is not a valid workspace path`;
  if (!isMarkdown(safe)) return `"${path}" must end in .md — this connector can only touch notes`;
  if (isProtectedPath(safe)) return `"${path}" is a protected path`;
  return null;
}

function splitWorkspace(workspace: string): { owner: string; repo: string } | null {
  const parts = workspace.split("/");
  if (parts.length !== 2 || !parts[0] || !parts[1]) return null;
  return { owner: parts[0], repo: parts[1] };
}

/**
 * Resolves the workspace this grant covers and confirms the App still has
 * access to it. Re-checked on every call rather than trusted from the token:
 * an installation can be removed after the token was issued, and that must
 * take effect immediately.
 */
async function openWorkspace(ctx: ToolContext) {
  const parts = splitWorkspace(ctx.grant.workspace);
  if (!parts) return { ok: false as const, text: "This connection has no valid workspace." };
  const access = await checkRepoConnected(ctx.grant.gh, parts.owner, parts.repo);
  if (!access.ok) {
    return {
      ok: false as const,
      text: `The workspace ${ctx.grant.workspace} is no longer connected to the app for this account.`,
    };
  }
  return { ok: true as const, ...parts, meta: access.meta, branch: access.meta.default_branch };
}

type OpenWorkspace = { owner: string; repo: string; branch: string };

/**
 * The workspace's meta file, with the blob SHA to write it back against.
 *
 * Missing, unreadable or malformed all answer the same way — an empty meta
 * and no SHA — because every one of them means the same thing here: there is
 * nothing remembered yet, so read the notes. See lib/workspace/note-meta.ts.
 */
async function readMeta(
  ctx: ToolContext,
  workspace: OpenWorkspace,
): Promise<{ meta: WorkspaceMeta; sha: string | null }> {
  const file = await getFileWithSha(
    ctx.grant.gh,
    workspace.owner,
    workspace.repo,
    META_FILE,
    workspace.branch,
  ).catch(() => null);
  return { meta: parseMeta(file?.content ?? null), sha: file?.sha ?? null };
}

/** Every note in the workspace with its current blob SHA. */
async function noteManifest(
  ctx: ToolContext,
  workspace: OpenWorkspace,
): Promise<{ path: string; sha: string }[]> {
  const tree = await getTree(ctx.grant.gh, workspace.owner, workspace.repo, workspace.branch);
  return tree.tree
    .filter((e) => e.type === "blob" && isMarkdown(e.path) && !isProtectedPath(e.path))
    .map((e) => ({ path: e.path, sha: e.sha ?? "" }))
    .sort((a, b) => a.path.localeCompare(b.path));
}

/**
 * Reads notes and turns each into what the cache remembers about it: the tags
 * the app's own search would find (frontmatter plus inline hashtags, see
 * lib/workspace/tags.ts) and the two frontmatter fields this tool set names.
 * `related` is left out — nothing in a note says it, so a read can only
 * destroy what a model put there.
 */
async function entriesFromNotes(
  ctx: ToolContext,
  workspace: OpenWorkspace,
  paths: string[],
): Promise<MetaUpdate[]> {
  const out: MetaUpdate[] = [];
  for (let i = 0; i < paths.length; i += META_READ_BATCH) {
    const slice = paths.slice(i, i + META_READ_BATCH);
    const files = await readManyFiles(
      ctx.grant.gh,
      workspace.owner,
      workspace.repo,
      workspace.branch,
      slice,
    ).catch(() => new Map());
    for (const path of slice) {
      const file = files.get(path);
      if (!file) continue;
      out.push({
        path,
        sha: file.sha,
        tags: extractTags(file.content),
        type: readFrontmatterKey(file.content, "type"),
        status: readFrontmatterKey(file.content, "status"),
      });
    }
  }
  return out;
}

/** The write that puts the meta file back, created if it was not there. */
function metaOp(meta: WorkspaceMeta, sha: string | null): BatchOp {
  const content = serializeMeta(meta);
  return sha === null
    ? { kind: "put", path: META_FILE, content, ifAbsent: true }
    : { kind: "put", path: META_FILE, content, expectedSha: sha };
}

/** The meta brought up to date against the notes, and how many had to be read. */
async function freshMeta(
  ctx: ToolContext,
  workspace: OpenWorkspace,
  meta: WorkspaceMeta,
  manifest: { path: string; sha: string }[],
): Promise<{ meta: WorkspaceMeta; read: number; skipped: number }> {
  const pruned = pruneMeta(meta, manifest.map((m) => m.path));
  const stale = staleNotes(pruned, manifest);
  const readable = stale.slice(0, SEARCH_MAX_FILES);
  if (readable.length === 0) return { meta: pruned, read: 0, skipped: 0 };
  const updates = await entriesFromNotes(ctx, workspace, readable);
  return {
    meta: mergeMeta(pruned, updates),
    read: updates.length,
    skipped: stale.length - readable.length,
  };
}

/**
 * The workspace's settings.json, or the defaults when it has none.
 *
 * Read per call rather than carried on the grant: a setting changed in the app
 * should hold for the next tool call, not the next connection.
 */
async function workspaceSettings(
  ctx: ToolContext,
  workspace: OpenWorkspace,
): Promise<AppSettings | null> {
  for (const path of configPathCandidates("settings.json")) {
    try {
      const text = await getFileContent(
        ctx.grant.gh,
        workspace.owner,
        workspace.repo,
        path,
        workspace.branch,
      );
      return parseSettings(text);
    } catch {
      // Not there, or not readable — try where it used to live, then give up.
    }
  }
  return null;
}

/**
 * The workspace's own attachment folder, as its settings.json says, or "" when
 * it has none — which means "beside whatever note this is about", the same
 * reading the app gives an empty setting.
 */
async function attachmentFolder(ctx: ToolContext, workspace: OpenWorkspace): Promise<string> {
  return (await workspaceSettings(ctx, workspace))?.attachmentFolder ?? "";
}

/**
 * The guide for get_workspace_guide (lib/workspace/workspace-guide.ts).
 *
 * Types, statuses and tags come from the metadata cache, brought up to date in
 * memory the way find_notes does it; nothing is written. Which keys a type uses
 * is not in the cache, so a few notes of each type are read for it.
 */
async function buildGuide(ctx: ToolContext, workspace: OpenWorkspace): Promise<string> {
  const [settings, manifest, { meta: cached }] = await Promise.all([
    workspaceSettings(ctx, workspace),
    noteManifest(ctx, workspace),
    readMeta(ctx, workspace),
  ]);
  const { meta } = await freshMeta(ctx, workspace, cached, manifest);
  const templatePaths = manifest.map((m) => m.path).filter(isTemplatePath);
  // Dot-folders (the archive, the templates) are not where notes live.
  const live = Object.entries(meta.notes).filter(
    ([path]) => !path.split("/").some((seg) => seg.startsWith(".")),
  );
  const notesMeta = { ...meta, notes: Object.fromEntries(live) };

  const perType = new Map<string, number>();
  const sample: string[] = [];
  for (const [path, entry] of live) {
    if (!entry.type || sample.length >= GUIDE_MAX_NOTES) continue;
    const n = perType.get(entry.type) ?? 0;
    if (n >= GUIDE_NOTES_PER_TYPE) continue;
    perType.set(entry.type, n + 1);
    sample.push(path);
  }
  const files = await readManyFiles(
    ctx.grant.gh,
    workspace.owner,
    workspace.repo,
    workspace.branch,
    [...sample, ...templatePaths.slice(0, GUIDE_MAX_NOTES)],
  ).catch(() => new Map<string, { content: string }>());

  // A note that was not read still counts towards its type and its folder.
  const typed = live.flatMap(([path, entry]) =>
    entry.type ? [{ path, content: files.get(path)?.content ?? typeSeed(entry.type) }] : [],
  );
  const templates = templatePaths.map((path) => ({
    path,
    content: files.get(path)?.content ?? "",
  }));
  const types = noteTypes([...typed, ...templates]).map(
    (t): GuideType => ({
      name: t.name,
      count: t.notes.length,
      columns: t.columns,
      folder: t.folder,
      template: t.template,
      statuses: fieldCounts(
        { ...notesMeta, notes: Object.fromEntries(live.filter(([, e]) => e.type === t.name)) },
        "status",
      ).map((s) => s.value),
    }),
  );

  return workspaceGuide({
    settings: settings ?? DEFAULT_SETTINGS,
    types,
    // The vocabulary also remembers tags no note carries any more.
    tags: tagCounts(notesMeta).filter((t) => t.count > 0),
    templates: templates.map((t) => ({ path: t.path, type: readFrontmatterKey(t.content, "type") })),
    unread: staleNotes(meta, manifest).length,
  });
}

/**
 * The workspace's conventions, for the `instructions` field of the MCP
 * initialize result (lib/mcp/instructions.ts). Here rather than there because
 * resolving the grant's workspace is this module's job.
 *
 * Answers `undefined` for anything that goes wrong, including a workspace the
 * App no longer reaches: a client's connection must not fail over an optional
 * field, and the tools re-check access on every call anyway.
 */
export async function mcpInstructions(grant: AccessGrant): Promise<string | undefined> {
  try {
    const workspace = await openWorkspace({ grant, ip: null, userAgent: null });
    if (!workspace.ok) return undefined;
    // The workspace's protocols when it has active ones; its rules file
    // (rules.md, AGENTS.md, CLAUDE.md) only when it has none, so the two can
    // never both be in front of the model saying different things.
    const fromProtocols = await protocolInstructions(protocolContext({ grant, ip: null, userAgent: null })).catch(() => undefined);
    return withGuidePointer(
      fromProtocols ??
        (await workspaceInstructions(
          grant.gh,
          workspace.owner,
          workspace.repo,
          workspace.branch,
        )),
    );
  } catch {
    return undefined;
  }
}

async function commit(
  ctx: ToolContext,
  ops: BatchOp[],
  message: string,
): Promise<ToolResult> {
  const workspace = await openWorkspace(ctx);
  if (!workspace.ok) return workspace;
  const branchError = checkBranchWritable(workspace.meta, workspace.branch);
  if (branchError) {
    return { ok: false, text: "This deployment does not allow writes to the default branch." };
  }

  try {
    const result = await commitBatch(
      ctx.grant.gh,
      workspace.owner,
      workspace.repo,
      workspace.branch,
      message,
      ops,
    );
    if (result.committed) {
      for (const op of ops) {
        auditLog({
          user_login: ctx.grant.login || null,
          user_id: ctx.grant.sub ? Number(ctx.grant.sub) : null,
          repo_id: workspace.meta.id,
          repo_full_name: workspace.meta.full_name,
          branch: workspace.branch,
          path: op.kind === "move" ? `${op.oldPath} -> ${op.newPath}` : (op as { path: string }).path,
          op: op.kind === "put" ? "put" : op.kind === "move" ? "move" : "delete",
          commit_sha: result.commitSha ?? null,
          ip: ctx.ip,
          user_agent: ctx.userAgent,
        });
      }
    }
    return { ok: true, text: `${message} (commit ${result.commitSha ?? "no-op"})` };
  } catch (e) {
    if (e instanceof BatchConflictError) {
      return { ok: false, text: `Already exists: ${e.paths.join(", ")}` };
    }
    if (e instanceof BatchStaleError) {
      // Say what to do, not just what went wrong: the edit was built from a
      // version that is gone, so re-reading is the only way to redo it
      // correctly. Nothing was written.
      const gone = e.paths.filter((p) => e.actual[p] === null);
      const changed = e.paths.filter((p) => e.actual[p] !== null);
      const parts: string[] = [];
      if (changed.length > 0) {
        parts.push(`changed since you read ${changed.length === 1 ? "it" : "them"}: ${changed.join(", ")}`);
      }
      if (gone.length > 0) parts.push(`no longer there: ${gone.join(", ")}`);
      return {
        ok: false,
        text: `Nothing was written — ${parts.join("; ")}. Read the note again and redo the edit against what it says now.`,
      };
    }
    return { ok: false, text: e instanceof Error ? e.message : "The write failed." };
  }
}

export async function executeMcpTool(
  name: string,
  input: Record<string, unknown>,
  ctx: ToolContext,
): Promise<ToolResult> {
  try {
    return await runTool(name, input, ctx);
  } catch (e) {
    // A GitHub failure (expired token, rate limit, network) is something the
    // model can react to — report it as a failed tool result rather than a
    // JSON-RPC error, which the client would surface as the whole call
    // breaking rather than this one step not working.
    return { ok: false, text: e instanceof Error ? e.message : "The workspace could not be reached." };
  }
}

/** The protocol module's view of a tool call: the grant, and how to open its workspace. */
function protocolContext(ctx: ToolContext): ProtocolToolContext {
  return { ...ctx, open: () => openWorkspace(ctx) };
}

/** The workspace's protocols as MCP Resources (read-only). */
export function mcpResources(ctx: ToolContext): ResourceProvider {
  const pctx = protocolContext(ctx);
  return {
    list: () => listProtocolResources(pctx),
    templates: () => protocolResourceTemplates(ctx.grant),
    read: (uri) => readProtocolResource(uri, pctx),
  };
}

async function runTool(
  name: string,
  input: Record<string, unknown>,
  ctx: ToolContext,
): Promise<ToolResult> {
  if (PROTOCOL_TOOL_NAMES.has(name)) return runProtocolTool(name, input, protocolContext(ctx));
  switch (name) {
    case "get_workspace_guide": {
      const workspace = await openWorkspace(ctx);
      if (!workspace.ok) return workspace;
      return { ok: true, text: await buildGuide(ctx, workspace) };
    }

    case "list_notes": {
      const workspace = await openWorkspace(ctx);
      if (!workspace.ok) return workspace;
      const tree = await getTree(ctx.grant.gh, workspace.owner, workspace.repo, workspace.branch);
      const paths = tree.tree
        .filter((e) => e.type === "blob" && isMarkdown(e.path) && !isProtectedPath(e.path))
        .map((e) => e.path)
        .sort();
      return {
        ok: true,
        text: paths.length === 0 ? "(this workspace has no notes)" : paths.join("\n"),
      };
    }

    case "search_notes": {
      if (typeof input.query !== "string" || input.query.trim().length === 0) {
        return { ok: false, text: "query must be a non-empty string" };
      }
      const terms = parseQuery(input.query);
      if (terms.length === 0) {
        return { ok: false, text: "query must contain something to search for" };
      }
      const workspace = await openWorkspace(ctx);
      if (!workspace.ok) return workspace;

      const tree = await getTree(ctx.grant.gh, workspace.owner, workspace.repo, workspace.branch);
      const paths = tree.tree
        .filter((e) => e.type === "blob" && isMarkdown(e.path) && !isProtectedPath(e.path))
        .map((e) => e.path)
        .sort();
      const readable = paths.slice(0, SEARCH_MAX_FILES);

      const matches: NoteMatch[] = [];
      for (let i = 0; i < readable.length; i += SEARCH_CONCURRENCY) {
        const slice = readable.slice(i, i + SEARCH_CONCURRENCY);
        const read = await Promise.all(
          slice.map(async (path) => {
            try {
              return {
                path,
                content: await getFileContent(
                  ctx.grant.gh,
                  workspace.owner,
                  workspace.repo,
                  path,
                  workspace.branch,
                ),
              };
            } catch {
              // One unreadable note must not fail the whole search.
              return null;
            }
          }),
        );
        for (const file of read) {
          if (!file) continue;
          const match = matchNote(file.path, file.content, terms);
          if (match) matches.push(match);
        }
      }

      const truncated =
        tree.truncated ||
        paths.length > SEARCH_MAX_FILES ||
        matches.length > SEARCH_MAX_RESULTS;
      return {
        ok: true,
        text: formatMatches(matches.slice(0, SEARCH_MAX_RESULTS), truncated),
      };
    }

    case "read_note": {
      const problem = invalidNotePath(input.path);
      if (problem) return { ok: false, text: problem };
      const workspace = await openWorkspace(ctx);
      if (!workspace.ok) return workspace;
      try {
        const file = await getFileWithSha(
          ctx.grant.gh,
          workspace.owner,
          workspace.repo,
          input.path as string,
          workspace.branch,
        );
        // The version goes out with the content so an edit can be written back
        // against the version it was made from. It is one labelled line and a
        // blank one, ahead of the note, and both tool descriptions say it is
        // not part of the note.
        return { ok: true, text: `${versionLine(file.sha)}\n\n${file.content}` };
      } catch (e) {
        return { ok: false, text: e instanceof Error ? e.message : "Could not read that note." };
      }
    }

    case "write_note": {
      const problem = invalidNotePath(input.path);
      if (problem) return { ok: false, text: problem };
      if (typeof input.content !== "string") {
        return { ok: false, text: "content must be a string" };
      }
      if (input.expected_sha !== undefined && typeof input.expected_sha !== "string") {
        return { ok: false, text: "expected_sha must be the version string read_note reported" };
      }
      const path = input.path as string;
      return commit(
        ctx,
        [
          {
            kind: "put",
            path,
            content: input.content,
            ...(input.expected_sha === undefined
              ? {}
              : { expectedSha: input.expected_sha as string }),
          },
        ],
        `Update ${path}`,
      );
    }

    case "append_note": {
      const problem = invalidNotePath(input.path);
      if (problem) return { ok: false, text: problem };
      if (typeof input.content !== "string") {
        return { ok: false, text: "content must be a string" };
      }
      if (input.separator !== undefined && typeof input.separator !== "string") {
        return { ok: false, text: "separator must be a string" };
      }
      const separator = typeof input.separator === "string" ? input.separator : "\n\n";
      return appendToNote(ctx, input.path as string, input.content as string, separator);
    }

    case "set_note_meta": {
      const problem = invalidNotePath(input.path);
      if (problem) return { ok: false, text: problem };
      const set =
        input.set && typeof input.set === "object" && !Array.isArray(input.set)
          ? (input.set as Record<string, unknown>)
          : {};
      const remove = Array.isArray(input.remove) ? input.remove : [];
      for (const [k, v] of Object.entries(set)) {
        if (typeof v !== "string") {
          return { ok: false, text: `set.${k} must be a string` };
        }
      }
      for (const k of remove) {
        if (typeof k !== "string") return { ok: false, text: "remove must be field names" };
      }
      if (Object.keys(set).length === 0 && remove.length === 0) {
        return { ok: false, text: "Nothing to change: pass `set`, `remove`, or both." };
      }

      const workspace = await openWorkspace(ctx);
      if (!workspace.ok) return workspace;
      const path = input.path as string;

      // Read it here rather than making the model do it — same bargain as
      // append_note. The write is guarded by the SHA this read returned, so a
      // body edit that lands in between is not lost: the batch is refused.
      const existing = await getFileWithSha(
        ctx.grant.gh,
        workspace.owner,
        workspace.repo,
        path,
        workspace.branch,
      ).catch(() => null);
      if (!existing) return { ok: false, text: `No note at ${path}.` };

      let next = existing.content;
      for (const key of remove as string[]) next = setFrontmatterKey(next, key, null);
      for (const [key, value] of Object.entries(set)) {
        next = setFrontmatterKey(next, key, value as string);
      }
      if (next === existing.content) {
        return { ok: true, text: `${path} already says that; nothing to change.` };
      }

      // "Set icon" reads wrong in the history for a field that was cleared, so
      // the two halves are named separately.
      const parts = [
        Object.keys(set).length > 0 ? `Set ${Object.keys(set).join(", ")}` : null,
        remove.length > 0 ? `clear ${(remove as string[]).join(", ")}` : null,
      ].filter(Boolean) as string[];
      const summary = parts.join(" and ");
      return commit(
        ctx,
        [{ kind: "put", path, content: next, expectedSha: existing.sha }],
        `${summary[0].toUpperCase()}${summary.slice(1)} on ${path}`,
      );
    }

    case "list_tasks": {
      const workspace = await openWorkspace(ctx);
      if (!workspace.ok) return workspace;
      const includeDone = input.include_done === true;

      const scan = await scanWorkspaceTasks(
        ctx.grant.gh,
        workspace.owner,
        workspace.repo,
        workspace.branch,
      );
      const shown = includeDone ? scan.tasks : scan.tasks.filter((t) => !t.checked);

      if (shown.length === 0) {
        // An empty list has two very different meanings, and guessing wrong
        // would have the model report "nothing to do" to somebody whose notes
        // are simply not opted in.
        const anyFolderOptedIn = scan.folders.some((f) => f.effective === "include");
        return {
          ok: true,
          text: anyFolderOptedIn
            ? "No open tasks."
            : "No folder in this workspace has task scanning turned on, so there is nothing to list. The workspace owner turns it on per folder in the app.",
        };
      }

      const lines = shown.map(
        (t) => `${t.checked ? "[x]" : "[ ]"} ${t.path}:${t.line}  ${t.text}`,
      );
      if (scan.truncated) {
        lines.push("", "(more notes were opted in than could be scanned — this list is partial)");
      }
      return { ok: true, text: lines.join("\n") };
    }

    case "complete_task": {
      const problem = invalidNotePath(input.path);
      if (problem) return { ok: false, text: problem };
      if (typeof input.line !== "number" || !Number.isInteger(input.line) || input.line < 1) {
        return { ok: false, text: "line must be the 1-based line number list_tasks reported" };
      }
      if (input.done !== undefined && typeof input.done !== "boolean") {
        return { ok: false, text: "done must be true or false" };
      }
      const workspace = await openWorkspace(ctx);
      if (!workspace.ok) return workspace;
      const path = input.path as string;
      const done = input.done !== false;

      let file: { content: string; sha: string };
      try {
        file = await getFileWithSha(
          ctx.grant.gh,
          workspace.owner,
          workspace.repo,
          path,
          workspace.branch,
        );
      } catch {
        return { ok: false, text: `There is no note at ${path}.` };
      }

      // toggleTaskLine answers null when that line is not a task item, which
      // is how a stale line number is caught: the note moved on since it was
      // listed, and flipping whatever is there now would corrupt it.
      const next = toggleTaskLine(file.content, input.line, done);
      if (next === null) {
        return {
          ok: false,
          text: `Line ${input.line} of ${path} is not a task. The note has probably changed since you listed it — list the tasks again.`,
        };
      }
      if (next === file.content) {
        return { ok: true, text: `Already ${done ? "done" : "open"}: ${path}:${input.line}` };
      }

      return commit(
        ctx,
        [{ kind: "put", path, content: next, expectedSha: file.sha }],
        `${done ? "Complete" : "Reopen"} task in ${path}`,
      );
    }

    case "move_note": {
      const fromProblem = invalidNotePath(input.from);
      if (fromProblem) return { ok: false, text: fromProblem };
      const toProblem = invalidNotePath(input.to);
      if (toProblem) return { ok: false, text: toProblem };
      const from = input.from as string;
      const to = input.to as string;
      return commit(ctx, [{ kind: "move", oldPath: from, newPath: to }], `Move ${from} to ${to}`);
    }

    case "replace_in_notes": {
      if (typeof input.find !== "string") {
        return { ok: false, text: "find must be a string" };
      }
      if (typeof input.replace !== "string") {
        return { ok: false, text: "replace must be a string" };
      }
      if (input.message !== undefined && typeof input.message !== "string") {
        return { ok: false, text: "message must be a string" };
      }
      const pattern = buildPattern(input.find, {
        regex: input.regex === true,
        maxLength: REPLACE_MAX_PATTERN,
      });
      if ("error" in pattern) return { ok: false, text: pattern.error };

      let only: Set<string> | null = null;
      if (input.paths !== undefined) {
        if (!Array.isArray(input.paths) || input.paths.length === 0) {
          return { ok: false, text: "paths must be a non-empty array when given" };
        }
        for (const path of input.paths) {
          const problem = invalidNotePath(path);
          if (problem) return { ok: false, text: problem };
        }
        only = new Set(input.paths as string[]);
      }
      const under = typeof input.under === "string" ? input.under : "";

      const workspace = await openWorkspace(ctx);
      if (!workspace.ok) return workspace;

      const tree = await getTree(ctx.grant.gh, workspace.owner, workspace.repo, workspace.branch);
      const candidates = tree.tree
        .filter(
          (e) =>
            e.type === "blob" &&
            isMarkdown(e.path) &&
            !isProtectedPath(e.path) &&
            (only ? only.has(e.path) : underFolder(e.path, under)),
        )
        .map((e) => e.path)
        .sort();
      if (candidates.length === 0) {
        return { ok: true, text: "No notes matched that filter, so nothing was read." };
      }
      const readable = candidates.slice(0, REPLACE_MAX_FILES);

      // Read them all in as few requests as GitHub will allow. This is the
      // whole point of the tool: the contents endpoint costs one rate-limit
      // unit per note, which is what a workspace-wide conversion runs out of.
      let files: Map<string, { content: string; sha: string }>;
      try {
        files = await readManyFiles(
          ctx.grant.gh,
          workspace.owner,
          workspace.repo,
          workspace.branch,
          readable,
        );
      } catch {
        // GraphQL is denied to some tokens and absent on older Enterprise
        // Server. Falling back is slower and costs a request per note, but a
        // conversion that works is worth more than one that is cheap.
        files = new Map();
      }
      const missing = readable.filter((path) => !files.has(path));
      for (let i = 0; i < missing.length; i += SEARCH_CONCURRENCY) {
        const slice = missing.slice(i, i + SEARCH_CONCURRENCY);
        const read = await Promise.all(
          slice.map(async (path) => {
            try {
              return {
                path,
                file: await getFileWithSha(
                  ctx.grant.gh,
                  workspace.owner,
                  workspace.repo,
                  path,
                  workspace.branch,
                ),
              };
            } catch {
              // One unreadable note must not fail the conversion; it simply is
              // not one of the notes this call changed, and the count says so.
              return null;
            }
          }),
        );
        for (const entry of read) {
          if (entry) files.set(entry.path, entry.file);
        }
      }

      const changes: NoteChange[] = [];
      /** The version each change was derived from, for the guard on its put. */
      const readAt = new Map<string, string>();
      for (const path of readable) {
        const file = files.get(path);
        if (!file) continue;
        const change = replaceInNote(path, file.content, pattern, input.replace as string);
        if (!change) continue;
        readAt.set(path, file.sha);
        changes.push(change);
      }

      const truncated = tree.truncated || candidates.length > REPLACE_MAX_FILES;
      const report = formatChanges(changes, {
        dryRun: input.dry_run === true,
        scanned: readable.length,
        truncated,
        maxFiles: REPLACE_MAX_FILES,
      });
      if (input.dry_run === true || changes.length === 0) {
        return { ok: true, text: report };
      }
      if (changes.length > REPLACE_MAX_CHANGES) {
        return {
          ok: false,
          text: `That would change ${changes.length} notes, which is more than one call may commit (max ${REPLACE_MAX_CHANGES}). Narrow it with \`under\` or \`paths\`, or run it as several conversions.`,
        };
      }

      // Each put is guarded by the SHA the note was read at: between the read
      // and the commit the workspace is still live, and a note somebody else
      // changed in that window must not be overwritten with a conversion of
      // the version before theirs.
      const ops: BatchOp[] = changes.map((c) => ({
        kind: "put" as const,
        path: c.path,
        content: c.content,
        expectedSha: readAt.get(c.path),
      }));
      const message =
        typeof input.message === "string" && input.message.trim().length > 0
          ? input.message.trim()
          : `Replace in ${ops.length} note${ops.length === 1 ? "" : "s"}`;
      const result = await commit(ctx, ops, message);
      return result.ok ? { ok: true, text: `${report}\n\n${result.text}` } : result;
    }

    case "edit_notes": {
      if (!Array.isArray(input.edits) || input.edits.length === 0) {
        return { ok: false, text: "edits must be a non-empty array" };
      }
      if (input.edits.length > MAX_EDITS) {
        return { ok: false, text: `Too many edits in one call (max ${MAX_EDITS})` };
      }
      if (input.message !== undefined && typeof input.message !== "string") {
        return { ok: false, text: "message must be a string" };
      }
      const workspace = await openWorkspace(ctx);
      if (!workspace.ok) return workspace;

      // Validate the whole list before touching anything. A batch is all or
      // nothing, so a bad edit at the end must not have the earlier ones
      // already read and half-built.
      type Edit = {
        action: string;
        path?: unknown;
        content?: unknown;
        from?: unknown;
        to?: unknown;
        separator?: unknown;
      };
      const edits = input.edits as Edit[];
      for (const [i, edit] of edits.entries()) {
        const at = `edit ${i + 1}`;
        if (!edit || typeof edit !== "object") return { ok: false, text: `${at}: not an object` };
        switch (edit.action) {
          case "write":
          case "append": {
            const problem = invalidNotePath(edit.path);
            if (problem) return { ok: false, text: `${at}: ${problem}` };
            if (typeof edit.content !== "string") {
              return { ok: false, text: `${at}: content must be a string` };
            }
            break;
          }
          case "delete": {
            const problem = invalidNotePath(edit.path);
            if (problem) return { ok: false, text: `${at}: ${problem}` };
            break;
          }
          case "move": {
            const fromProblem = invalidNotePath(edit.from);
            if (fromProblem) return { ok: false, text: `${at}: ${fromProblem}` };
            const toProblem = invalidNotePath(edit.to);
            if (toProblem) return { ok: false, text: `${at}: ${toProblem}` };
            break;
          }
          default:
            return {
              ok: false,
              text: `${at}: action must be write, append, move or delete`,
            };
        }
      }

      // An append has to know what the note says now. Read those, and only
      // those, before building the ops.
      const appendPaths = [
        ...new Set(
          edits.filter((e) => e.action === "append").map((e) => e.path as string),
        ),
      ];
      const current = new Map<string, { content: string; sha: string } | null>();
      for (let i = 0; i < appendPaths.length; i += SEARCH_CONCURRENCY) {
        const slice = appendPaths.slice(i, i + SEARCH_CONCURRENCY);
        await Promise.all(
          slice.map(async (path) => {
            try {
              current.set(
                path,
                await getFileWithSha(
                  ctx.grant.gh,
                  workspace.owner,
                  workspace.repo,
                  path,
                  workspace.branch,
                ),
              );
            } catch {
              current.set(path, null);
            }
          }),
        );
      }

      const ops: BatchOp[] = [];
      // What each note says so far *within this batch*. Tree entries apply in
      // order and the last one for a path wins, so an edit that builds on an
      // earlier one in the same call has to build on what that left — not on
      // what the note said when it was read. Without this, writing a note and
      // then appending to it in one call silently drops the write.
      const running = new Map<string, string>();
      for (const edit of edits) {
        switch (edit.action) {
          case "write": {
            const path = edit.path as string;
            const content = edit.content as string;
            running.set(path, content);
            ops.push({ kind: "put", path, content });
            break;
          }
          case "append": {
            const path = edit.path as string;
            const existing = current.get(path) ?? null;
            const separator = typeof edit.separator === "string" ? edit.separator : "\n\n";
            const earlier = running.has(path);
            const base = earlier ? running.get(path)! : existing?.content ?? null;
            const content = appended(base, edit.content as string, separator);
            running.set(path, content);
            // Guards belong to the first edit that touches a path. A later one
            // in the same batch is building on this batch, not on the remote,
            // so re-stating the guard would be about a version this op was
            // never derived from.
            if (earlier) {
              ops.push({ kind: "put", path, content });
            } else {
              ops.push(
                existing
                  ? { kind: "put", path, content, expectedSha: existing.sha }
                  : { kind: "put", path, content, ifAbsent: true },
              );
            }
            break;
          }
          case "move":
            ops.push({
              kind: "move",
              oldPath: edit.from as string,
              newPath: edit.to as string,
            });
            break;
          default:
            ops.push({ kind: "delete", path: edit.path as string });
        }
      }

      const message =
        typeof input.message === "string" && input.message.trim().length > 0
          ? input.message.trim()
          : `Edit ${ops.length} note${ops.length === 1 ? "" : "s"}`;
      return commit(ctx, ops, message);
    }

    case "delete_note": {
      const problem = invalidNotePath(input.path);
      if (problem) return { ok: false, text: problem };
      const path = input.path as string;
      return commit(ctx, [{ kind: "delete", path }], `Delete ${path}`);
    }

    case "backlinks": {
      const problem = invalidNotePath(input.path);
      if (problem) return { ok: false, text: problem };
      const workspace = await openWorkspace(ctx);
      if (!workspace.ok) return workspace;
      const target = input.path as string;

      const tree = await getTree(ctx.grant.gh, workspace.owner, workspace.repo, workspace.branch);
      // Resolution needs every path, not just the ones being read: a bare
      // `[[Meeting]]` resolves by basename, and leaving a candidate out would
      // make an ambiguous link look unambiguous.
      const allPaths = tree.tree.filter((e) => e.type === "blob").map((e) => e.path);
      if (!allPaths.includes(target)) {
        return { ok: false, text: `There is no note at ${target}.` };
      }

      const notes = allPaths
        .filter((p) => isMarkdown(p) && !isProtectedPath(p) && p !== target)
        .sort();
      const readable = notes.slice(0, SEARCH_MAX_FILES);

      const links: Backlink[] = [];
      for (let i = 0; i < readable.length; i += SEARCH_CONCURRENCY) {
        const slice = readable.slice(i, i + SEARCH_CONCURRENCY);
        const read = await Promise.all(
          slice.map(async (path) => {
            try {
              return {
                path,
                content: await getFileContent(
                  ctx.grant.gh,
                  workspace.owner,
                  workspace.repo,
                  path,
                  workspace.branch,
                ),
              };
            } catch {
              return null;
            }
          }),
        );
        for (const file of read) {
          if (!file) continue;
          links.push(...backlinksIn(file.path, file.content, target, allPaths));
        }
      }

      const truncated = tree.truncated || notes.length > SEARCH_MAX_FILES;
      return { ok: true, text: formatBacklinks(target, links, truncated) };
    }

    case "note_history": {
      const problem = invalidNotePath(input.path);
      if (problem) return { ok: false, text: problem };
      if (input.limit !== undefined && typeof input.limit !== "number") {
        return { ok: false, text: "limit must be a number" };
      }
      const workspace = await openWorkspace(ctx);
      if (!workspace.ok) return workspace;
      const path = input.path as string;

      const commits = await recentCommitsForPath(
        ctx.grant.gh,
        workspace.owner,
        workspace.repo,
        workspace.branch,
        path,
        typeof input.limit === "number" ? input.limit : 10,
      );
      if (commits.length === 0) {
        return { ok: true, text: `No recorded changes to ${path}.` };
      }
      return {
        ok: true,
        text: commits
          .map((c) => {
            const who = c.author ? ` — ${c.author}` : "";
            const when = c.date ? ` — ${c.date}` : "";
            return `${c.sha}  ${c.message}${who}${when}`;
          })
          .join("\n"),
      };
    }

    case "undo_change": {
      if (typeof input.change !== "string" || !/^[0-9a-f]{7,40}$/i.test(input.change.trim())) {
        return { ok: false, text: "change must be the id note_history reported" };
      }
      const workspace = await openWorkspace(ctx);
      if (!workspace.ok) return workspace;
      const branchError = checkBranchWritable(workspace.meta, workspace.branch);
      if (branchError) {
        return { ok: false, text: "This deployment does not allow writes to the default branch." };
      }

      const result = await revertCommit(
        ctx.grant.gh,
        workspace.owner,
        workspace.repo,
        workspace.branch,
        input.change.trim(),
      );
      if (!result.committed) {
        return { ok: true, text: "That change is already undone — nothing to put back." };
      }

      // Say what it actually did. A change can touch more than the note it was
      // looked up from, and the model should be able to report that rather
      // than assume one note moved.
      for (const { path, action } of result.reverted) {
        auditLog({
          user_login: ctx.grant.login || null,
          user_id: ctx.grant.sub ? Number(ctx.grant.sub) : null,
          repo_id: workspace.meta.id,
          repo_full_name: workspace.meta.full_name,
          branch: workspace.branch,
          path,
          op: action === "delete" ? "delete" : "put",
          commit_sha: result.commitSha ?? null,
          ip: ctx.ip,
          user_agent: ctx.userAgent,
        });
      }
      const restored = result.reverted.filter((r) => r.action === "restore").map((r) => r.path);
      const removed = result.reverted.filter((r) => r.action === "delete").map((r) => r.path);
      const parts: string[] = [];
      if (restored.length > 0) parts.push(`put back: ${restored.join(", ")}`);
      if (removed.length > 0) parts.push(`removed again: ${removed.join(", ")}`);
      return {
        ok: true,
        text: `Undone (change ${result.commitSha ?? "?"}) — ${parts.join("; ") || "nothing changed"}`,
      };
    }

    case "fetch_page": {
      if (typeof input.url !== "string" || input.url.trim().length === 0) {
        return { ok: false, text: "url must be a non-empty string" };
      }
      const url = input.url.trim();

      // Tied to the workspace even though it doesn't touch it: the grant's only
      // reason to exist is that workspace, so a connector whose installation
      // was removed loses this along with everything else. It also supplies the
      // audit entry's subject.
      const workspace = await openWorkspace(ctx);
      if (!workspace.ok) return workspace;

      const limit = await enforceRateLimit(
        `mcp-fetch-page:${ctx.grant.sub}`,
        FETCH_RATE_LIMIT,
        FETCH_RATE_WINDOW_MS,
      );
      if (!limit.ok) {
        return {
          ok: false,
          text: `Too many page fetches — try again in ${limit.retryAfterSeconds}s.`,
        };
      }

      const audit = (outcome: OutboundFetchAuditEntry["outcome"]) => {
        auditLog({
          user_login: ctx.grant.login || null,
          user_id: ctx.grant.sub ? Number(ctx.grant.sub) : null,
          repo_id: workspace.meta.id,
          repo_full_name: workspace.meta.full_name,
          ip: ctx.ip,
          user_agent: ctx.userAgent,
          op: "fetch-page",
          url,
          outcome,
        });
      };

      const page = await fetchPublicHtml(url, {
        userAgent: `${BRAND.userAgent}-mcp`,
        maxBytes: FETCH_MAX_BYTES,
        timeoutMs: FETCH_TIMEOUT_MS,
      });
      if (!page.ok) {
        audit(page.reason);
        if (page.reason === "unsupported-url") {
          return {
            ok: false,
            text: "That is not a public http(s) page this connector can read.",
          };
        }
        if (page.reason === "not-html") {
          return { ok: false, text: "That address is not an HTML page." };
        }
        return { ok: false, text: "The page could not be loaded." };
      }

      const article = extractArticle(page.html, page.url);
      if (!article.markdown) {
        audit("no-article");
        return { ok: false, text: "No readable article was found on that page." };
      }
      audit("ok");
      return {
        ok: true,
        text: articleMarkdown({ title: article.title, url: page.url, markdown: article.markdown }),
      };
    }

    case "save_image": {
      const fromUrl = typeof input.url === "string" && input.url.trim().length > 0;
      const fromBytes =
        typeof input.content_base64 === "string" && input.content_base64.trim().length > 0;
      if (fromUrl === fromBytes) {
        return {
          ok: false,
          text: "Pass url or content_base64 — exactly one of them.",
        };
      }
      if (input.path !== undefined && typeof input.path !== "string") {
        return { ok: false, text: "path must be a string" };
      }
      if (input.embed_in !== undefined) {
        const problem = invalidNotePath(input.embed_in);
        if (problem) return { ok: false, text: `embed_in: ${problem}` };
      }
      const embedIn = typeof input.embed_in === "string" ? input.embed_in : null;

      const workspace = await openWorkspace(ctx);
      if (!workspace.ok) return workspace;
      const branchError = checkBranchWritable(workspace.meta, workspace.branch);
      if (branchError) {
        return { ok: false, text: "This deployment does not allow writes to the default branch." };
      }

      // Where the bytes come from. The URL case goes through the same fence as
      // fetch_page and is audited the same way, refusals included.
      let bytes: Uint8Array;
      let sourceUrl: string | null = null;
      let declaredType = "";
      if (fromUrl) {
        const url = (input.url as string).trim();
        const limit = await enforceRateLimit(
          `mcp-fetch-image:${ctx.grant.sub}`,
          FETCH_RATE_LIMIT,
          FETCH_RATE_WINDOW_MS,
        );
        if (!limit.ok) {
          return {
            ok: false,
            text: `Too many image fetches — try again in ${limit.retryAfterSeconds}s.`,
          };
        }

        const audit = (outcome: OutboundFetchAuditEntry["outcome"]) => {
          auditLog({
            user_login: ctx.grant.login || null,
            user_id: ctx.grant.sub ? Number(ctx.grant.sub) : null,
            repo_id: workspace.meta.id,
            repo_full_name: workspace.meta.full_name,
            ip: ctx.ip,
            user_agent: ctx.userAgent,
            op: "fetch-image",
            url,
            outcome,
          });
        };

        const image = await fetchPublicImage(url, {
          userAgent: `${BRAND.userAgent}-mcp`,
          maxBytes: IMAGE_MAX_BYTES,
          timeoutMs: IMAGE_TIMEOUT_MS,
        });
        if (!image.ok) {
          audit(image.reason);
          if (image.reason === "unsupported-url") {
            return {
              ok: false,
              text: "That is not a public http(s) address this connector can read.",
            };
          }
          if (image.reason === "not-image") {
            return { ok: false, text: "That address did not answer with an image." };
          }
          if (image.reason === "too-large") {
            return {
              ok: false,
              text: `That image is over the ${IMAGE_MAX_BYTES / (1024 * 1024)} MiB limit.`,
            };
          }
          return { ok: false, text: "The image could not be loaded." };
        }
        audit("ok");
        bytes = image.bytes;
        sourceUrl = image.url;
        declaredType = image.contentType;
      } else {
        // A data: URL is accepted whole, the same as the in-app upload route,
        // because that is the shape a client most often already has.
        const raw = (input.content_base64 as string).replace(/^data:[^,]*,/, "").trim();
        const buffer = Buffer.from(raw, "base64");
        if (buffer.length === 0) {
          return { ok: false, text: "content_base64 carried no image data." };
        }
        if (buffer.length > IMAGE_MAX_BYTES) {
          return {
            ok: false,
            text: `That image is over the ${IMAGE_MAX_BYTES / (1024 * 1024)} MiB limit.`,
          };
        }
        bytes = buffer;
      }

      // What the bytes are decides the file's type. A Content-Type header and a
      // filename are both claims by whoever answered; the header is only used
      // to say so plainly when the two disagree.
      const kind = sniffImageExtension(bytes);
      if (!kind) {
        const claimed = declaredType ? ` It called itself ${declaredType}.` : "";
        return {
          ok: false,
          text: `Those bytes are not a PNG, JPEG, GIF, WebP, AVIF or BMP image.${claimed} SVG is never written into a workspace.`,
        };
      }

      // Where it goes. An explicit path is taken as given — including its
      // extension, which has to match what the bytes are — and is never
      // overwritten. Without one the workspace's own attachment folder decides,
      // falling back to the note being embedded into, and the name is made
      // unique the same way a pasted image's is.
      const explicit = typeof input.path === "string" && input.path.trim().length > 0;
      let dir: string;
      let desired: string;
      if (explicit) {
        const safe = safeRepoPath(input.path as string);
        if (!safe) return { ok: false, text: `"${input.path}" is not a valid workspace path` };
        if (isProtectedPath(safe)) return { ok: false, text: `"${safe}" is a protected path` };
        if (!hasUploadImageExtension(safe)) {
          return {
            ok: false,
            text: `"${safe}" must end in .png, .jpg, .jpeg, .gif, .webp, .avif or .bmp`,
          };
        }
        if (!sameImageType(extensionOf(safe), kind)) {
          return {
            ok: false,
            text: `Those bytes are a ${kind.slice(1).toUpperCase()} image, but "${safe}" says ${extensionOf(safe)}. Name it for what it is.`,
          };
        }
        dir = dirName(safe);
        desired = safe.split("/").pop() as string;
      } else {
        const setting = normalizeFolder(await attachmentFolder(ctx, workspace), "");
        dir = resolveFolder(setting, embedIn ? dirName(embedIn) : "");
        desired = sourceUrl ? imageNameFromUrl(sourceUrl, kind) : `image${kind}`;
      }

      const tree = await getTree(ctx.grant.gh, workspace.owner, workspace.repo, workspace.branch);
      const taken = tree.tree.filter((e) => e.type === "blob").map((e) => e.path);
      const name = explicit ? desired : uniqueAttachmentName(dir, desired, taken);
      const target = dir ? `${dir}/${name}` : name;

      if (explicit) {
        // The tree read lags a commit, so ask about this one path directly
        // rather than trusting the listing: an attachment is create-only and
        // replacing somebody's file by accident is the thing to avoid.
        const existing = await getFileSha(
          ctx.grant.gh,
          workspace.owner,
          workspace.repo,
          target,
          workspace.branch,
        );
        if (existing) {
          return {
            ok: false,
            text: `"${target}" already exists. Leave path out to be given a free name, or pick another.`,
          };
        }
      }

      const result = await putBinaryFile(
        ctx.grant.gh,
        workspace.owner,
        workspace.repo,
        target,
        Buffer.from(bytes).toString("base64"),
        `Add attachment ${target}`,
        workspace.branch,
      );
      auditLog({
        user_login: ctx.grant.login || null,
        user_id: ctx.grant.sub ? Number(ctx.grant.sub) : null,
        repo_id: workspace.meta.id,
        repo_full_name: workspace.meta.full_name,
        branch: workspace.branch,
        path: target,
        op: "put",
        commit_sha: result.commitSha,
        github_request_id: result.githubRequestId,
        ip: ctx.ip,
        user_agent: ctx.userAgent,
      });

      const embed = `![[${name}]]`;
      const saved = `Saved ${target} (commit ${result.commitSha ?? "unknown"}).`;
      if (!embedIn) return { ok: true, text: `${saved} Embed it with ${embed}` };

      // The image is committed by now, so a failed append is reported as what
      // it is — half of the job done — rather than as the whole call failing.
      const appendResult = await appendToNote(ctx, embedIn, embed, "\n\n");
      if (!appendResult.ok) {
        return {
          ok: false,
          text: `${saved} But ${embed} could not be added to ${embedIn}: ${appendResult.text}`,
        };
      }
      return { ok: true, text: `${saved} ${embed} added to ${embedIn}.` };
    }

    case "list_meta": {
      if (input.refresh !== undefined && typeof input.refresh !== "boolean") {
        return { ok: false, text: "refresh must be true or false" };
      }
      const workspace = await openWorkspace(ctx);
      if (!workspace.ok) return workspace;

      const manifest = await noteManifest(ctx, workspace);
      const { meta, sha } = await readMeta(ctx, workspace);
      const pruned = pruneMeta(meta, manifest.map((m) => m.path));
      const stale = staleNotes(pruned, manifest);

      let current = pruned;
      let committed = "";
      if (input.refresh === true && stale.length > 0) {
        const fresh = await freshMeta(ctx, workspace, pruned, manifest);
        current = fresh.meta;
        const write = await commit(
          ctx,
          [metaOp(current, sha)],
          `Refresh note metadata (${fresh.read} note${fresh.read === 1 ? "" : "s"})`,
        );
        if (!write.ok) return write;
        committed = `\n${write.text}`;
        if (fresh.skipped > 0) {
          committed += `\n${fresh.skipped} more were left for the next call (cap ${SEARCH_MAX_FILES}).`;
        }
      }

      const tags = tagCounts(current);
      const types = fieldCounts(current, "type");
      const statuses = fieldCounts(current, "status");
      const known = Object.values(current.notes);
      const untagged = known.filter((e) => e.tags.length === 0).length;
      const remaining =
        input.refresh === true ? staleNotes(current, manifest).length : stale.length;

      const lines = [
        `${manifest.length} notes, ${known.length} with a cached entry` +
          (remaining > 0
            ? `, ${remaining} out of date (call again with refresh: true to read them)`
            : ""),
        `${untagged} of the cached ones carry no tags`,
        "",
        tags.length > 0
          ? `Tags:\n${tags.map((t) => `  ${t.tag} (${t.count})`).join("\n")}`
          : "Tags: none yet",
      ];
      if (types.length > 0) {
        lines.push("", `type: ${types.map((t) => `${t.value} (${t.count})`).join(", ")}`);
      }
      if (statuses.length > 0) {
        lines.push(`status: ${statuses.map((t) => `${t.value} (${t.count})`).join(", ")}`);
      }
      return { ok: true, text: lines.join("\n") + committed };
    }

    case "find_notes": {
      if (input.tags !== undefined && !Array.isArray(input.tags)) {
        return { ok: false, text: "tags must be an array of strings" };
      }
      for (const key of ["type", "status", "folder", "related_to"] as const) {
        if (input[key] !== undefined && typeof input[key] !== "string") {
          return { ok: false, text: `${key} must be a string` };
        }
      }
      if (input.untagged !== undefined && typeof input.untagged !== "boolean") {
        return { ok: false, text: "untagged must be true or false" };
      }
      const query: MetaQuery = {
        tags: Array.isArray(input.tags)
          ? input.tags.filter((t): t is string => typeof t === "string")
          : undefined,
        type: input.type as string | undefined,
        status: input.status as string | undefined,
        folder: input.folder as string | undefined,
        untagged: input.untagged === true,
        relatedTo: input.related_to as string | undefined,
      };
      if (isEmptyQuery(query)) {
        return {
          ok: false,
          text: "Nothing to look for: pass tags, type, status, folder, untagged or related_to.",
        };
      }

      const workspace = await openWorkspace(ctx);
      if (!workspace.ok) return workspace;
      const manifest = await noteManifest(ctx, workspace);
      const { meta } = await readMeta(ctx, workspace);
      // Correct before fast: whatever the cache has not seen is read now, so a
      // cold cache is slow rather than wrong. Nothing is written — refreshing
      // the file is list_meta's job, where the commit is asked for.
      const fresh = await freshMeta(ctx, workspace, meta, manifest);
      const current = fresh.meta;

      const inbound = query.relatedTo ? relatedFrom(current, query.relatedTo) : undefined;
      const hits = Object.entries(current.notes)
        .filter(([path, entry]) => matchesMetaQuery(path, entry, query, inbound))
        .map(([path]) => path)
        .sort();

      if (hits.length === 0) {
        return {
          ok: true,
          text: "No notes match." + (fresh.read > 0 ? ` (${fresh.read} read to be sure.)` : ""),
        };
      }
      const shown = hits.slice(0, SEARCH_MAX_RESULTS);
      const notes: string[] = [];
      for (const path of shown) {
        const entry = current.notes[path];
        const bits = [
          entry.tags.length > 0 ? entry.tags.map((t) => `#${t}`).join(" ") : null,
          entry.type ? `type: ${entry.type}` : null,
          entry.status ? `status: ${entry.status}` : null,
        ].filter(Boolean);
        notes.push(bits.length > 0 ? `${path} — ${bits.join(", ")}` : path);
      }
      const more =
        hits.length > shown.length ? `\n… and ${hits.length - shown.length} more` : "";
      const slow =
        fresh.read > 0
          ? `\n\n(${fresh.read} notes were read to answer this; list_meta with refresh: true remembers them.)`
          : "";
      return { ok: true, text: `${hits.length} notes:\n${notes.join("\n")}${more}${slow}` };
    }

    case "set_meta": {
      if (!Array.isArray(input.updates) || input.updates.length === 0) {
        return { ok: false, text: "updates must be a non-empty array" };
      }
      if (input.updates.length > MAX_EDITS) {
        return { ok: false, text: `Too many notes in one call (max ${MAX_EDITS})` };
      }
      if (input.message !== undefined && typeof input.message !== "string") {
        return { ok: false, text: "message must be a string" };
      }

      type Update = {
        path?: unknown;
        tags?: unknown;
        type?: unknown;
        status?: unknown;
        related?: unknown;
      };
      const updates = input.updates as Update[];
      // The whole list is checked before anything is read: a batch is all or
      // nothing, and a bad path at the end must not leave the earlier notes
      // half-written.
      for (const [i, update] of updates.entries()) {
        const problem = invalidNotePath(update.path);
        if (problem) return { ok: false, text: `updates[${i}]: ${problem}` };
        for (const key of ["tags", "related"] as const) {
          const value = update[key];
          if (value === undefined) continue;
          if (!Array.isArray(value) || value.some((v) => typeof v !== "string")) {
            return { ok: false, text: `updates[${i}].${key} must be an array of strings` };
          }
        }
        for (const key of ["type", "status"] as const) {
          if (update[key] !== undefined && typeof update[key] !== "string") {
            return { ok: false, text: `updates[${i}].${key} must be a string` };
          }
        }
        for (const related of (update.related as string[] | undefined) ?? []) {
          const problem = invalidNotePath(related);
          if (problem) return { ok: false, text: `updates[${i}].related: ${problem}` };
        }
      }

      const workspace = await openWorkspace(ctx);
      if (!workspace.ok) return workspace;

      const paths = updates.map((u) => u.path as string);
      const files = await readManyFiles(
        ctx.grant.gh,
        workspace.owner,
        workspace.repo,
        workspace.branch,
        paths,
      );
      const missing = paths.filter((path) => !files.has(path));
      if (missing.length > 0) {
        return { ok: false, text: `No note at: ${missing.join(", ")}. Nothing was written.` };
      }

      const { meta, sha: metaSha } = await readMeta(ctx, workspace);
      const ops: BatchOp[] = [];
      const metaUpdates: MetaUpdate[] = [];
      for (const update of updates) {
        const path = update.path as string;
        const file = files.get(path)!;
        let next = file.content;
        const tags = update.tags as string[] | undefined;
        if (tags !== undefined) {
          // A flow list, which is what the app's own tag reader parses first
          // (lib/workspace/tags.ts) and what a person reading the note sees on
          // one line.
          next = setFrontmatterKey(
            next,
            "tags",
            tags.length > 0 ? `[${tags.map((t) => t.replace(/^#/, "").trim()).join(", ")}]` : null,
          );
        }
        for (const key of ["type", "status"] as const) {
          const value = update[key] as string | undefined;
          if (value === undefined) continue;
          next = setFrontmatterKey(next, key, value.trim() === "" ? null : value.trim());
        }
        const changed = next !== file.content;
        if (changed) ops.push({ kind: "put", path, content: next, expectedSha: file.sha });
        metaUpdates.push({
          path,
          // The SHA the note will have once this commit lands, so the cache is
          // not stale the instant it is written (lib/github/blob-sha.ts).
          sha: changed ? gitBlobSha(next) : file.sha,
          tags: extractTags(next),
          type: readFrontmatterKey(next, "type"),
          status: readFrontmatterKey(next, "status"),
          ...(update.related === undefined ? {} : { related: update.related as string[] }),
        });
      }

      const merged = mergeMeta(meta, metaUpdates);
      ops.push(metaOp(merged, metaSha));

      const written = ops.length - 1;
      const message =
        typeof input.message === "string" && input.message.trim() !== ""
          ? input.message.trim()
          : `Set metadata on ${updates.length} note${updates.length === 1 ? "" : "s"}`;
      const result = await commit(ctx, ops, message);
      if (!result.ok) return result;
      const unchanged = updates.length - written;
      return {
        ok: true,
        text:
          `${result.text}` +
          (unchanged > 0
            ? `\n${unchanged} note${unchanged === 1 ? "" : "s"} already said that; only the cache changed.`
            : ""),
      };
    }

    default:
      return { ok: false, text: `Unknown tool "${name}"` };
  }
}
