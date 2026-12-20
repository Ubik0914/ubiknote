// Runs each measured operation against a live `next start` pointed at
// fake-github.mjs, and writes one JSON file of readings.
//
//   node measure.mjs <server.log> <out.json>
//
// The server must already be up on APP with AXISNOTE_GH_TRACE=1 and its
// stdout going to <server.log>; run.sh arranges all of that. PERF_COOKIE and
// PERF_MCP_TOKEN come from session.mjs.
//
// Two phases, because the app keeps process-local caches (the repo metadata
// and installation allowlist in lib/security/repo-access.ts, 60s and 5min):
//
//   cold — the first request a fresh server sees, every cache empty. What
//          someone opening the app actually waits for.
//   warm — steady state, caches populated. What the second page view costs.
//
// Both are worth having, and quoting only one of them misleads.
import { TraceLog, summarise } from "./trace-log.mjs";

const APP = process.env.APP ?? "http://127.0.0.1:3100";
const GH = process.env.GH ?? "http://127.0.0.1:7777";
const [, , LOG_PATH, OUT_PATH] = process.argv;
const COOKIE = process.env.PERF_COOKIE;
const MCP_TOKEN = process.env.PERF_MCP_TOKEN;
if (!LOG_PATH || !COOKIE || !MCP_TOKEN) {
  console.error(
    "usage: node measure.mjs <server.log> [out.json]   (needs PERF_COOKIE, PERF_MCP_TOKEN)",
  );
  process.exit(2);
}

const log = new TraceLog(LOG_PATH);
const WORKSPACE = "/workspace/testuser/notes";

const get = (path) => fetch(`${APP}${path}`, { headers: { cookie: COOKIE } });

/** A page view: fetch the HTML and read it to the end, as a browser would. */
const page = (path) => async () => {
  const res = await get(path);
  const body = await res.text();
  return { status: res.status, bytes: body.length, body };
};

/** A same-origin write from the app's own UI. */
const send = async (path, body, method = "POST") => {
  const res = await fetch(`${APP}${path}`, {
    method,
    headers: { cookie: COOKIE, origin: APP, "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  const text = await res.text();
  let json;
  try {
    json = JSON.parse(text);
  } catch {
    json = null;
  }
  return { status: res.status, body: text, json };
};

const post = (path, body, method = "POST") => () => send(path, body, method);

/** A save of Note1.md, optionally carrying the guards a real client sends. */
const saveNote = (extra = {}) =>
  send(
    "/api/github/file",
    {
      owner: "testuser",
      repo: "notes",
      branch: "main",
      path: "Note1.md",
      content: `# Note 1\n\nedited ${Date.now()}-${Math.random()}\n`,
      message: "Update Note1.md",
      ...extra,
    },
    "PUT",
  );

/** A connector calling one MCP tool. */
const mcp = (name, args, id = 1) => async () => {
  const res = await fetch(`${APP}/api/mcp`, {
    method: "POST",
    headers: {
      authorization: `Bearer ${MCP_TOKEN}`,
      "content-type": "application/json",
    },
    body: JSON.stringify({
      jsonrpc: "2.0",
      id,
      method: "tools/call",
      params: { name, arguments: args },
    }),
  });
  return { status: res.status, body: await res.text() };
};

const OPS = {
  "open workspace": page(WORKSPACE),
  "open note": page(`${WORKSPACE}/note/Note1.md`),

  "save existing note": () => saveNote(),

  // A manual Save as the editor sends it: both guards, no amend chain. The
  // plain row above sends neither, which is a save nothing in the UI makes.
  "manual save (guarded)": {
    async setup() {
      const first = await saveNote();
      return { expectedSha: first.json.sha, baseCommitSha: first.json.commitSha };
    },
    run: (guards) => saveNote(guards),
  },

  // An autosave, which is the hot path: it fires every few seconds while
  // somebody types, and it carries parentCommitSha, so lib/github/amend.ts
  // replaces its own previous commit instead of stacking a new one. That costs
  // a sequence of calls a manual save never makes.
  "autosave (amends)": {
    async setup() {
      const first = await saveNote();
      return {
        expectedSha: first.json.sha,
        baseCommitSha: first.json.commitSha,
        parentCommitSha: first.json.commitSha,
      };
    },
    run: (guards) => saveNote(guards),
  },

  "mcp write_note": mcp("write_note", {
    path: "FromMcp.md",
    content: `# From MCP\n\n${Date.now()}\n`,
  }),

  // Five new notes in one commit — what a folder rename, a multi-note paste or
  // a link rewrite goes through. The MCP write above touches one file, so it
  // has one blob to upload and cannot show batched uploads at all.
  "batch put x5": () => {
    const stamp = Date.now();
    return post("/api/github/batch", {
      owner: "testuser",
      repo: "notes",
      branch: "main",
      message: "Batch of five",
      operations: Array.from({ length: 5 }, (_, i) => ({
        kind: "put",
        path: `Batch/${stamp}-${i}.md`,
        content: `# batch ${i}\n`,
      })),
    })();
  },

  "mcp move_note": mcp(
    "move_note",
    { from: "Note2.md", to: "Note2-moved.md" },
    2,
  ),

  // Three notes moved in one commit — a folder rename, or a drag of a
  // selection. Each move has to read its source blob's sha, and the MCP row
  // above moves one file, so it cannot show what that costs per file.
  "batch move x3": {
    async setup() {
      const stamp = Date.now();
      const from = [0, 1, 2].map((i) => `Move/${stamp}-${i}.md`);
      await send("/api/github/batch", {
        owner: "testuser",
        repo: "notes",
        branch: "main",
        message: "Seed three to move",
        operations: from.map((path, i) => ({
          kind: "put",
          path,
          content: `# move ${i}\n`,
        })),
      });
      return from;
    },
    run: (from) =>
      send("/api/github/batch", {
        owner: "testuser",
        repo: "notes",
        branch: "main",
        message: "Move three",
        operations: from.map((oldPath) => ({
          kind: "move",
          oldPath,
          newPath: oldPath.replace("/", "/moved-"),
        })),
      }),
  },
};

/** Operations that read only, so they can be measured cold without side effects. */
const COLD = ["open workspace", "open note"];

/**
 * Runs one operation and returns its reading.
 *
 * An operation may be a bare function, or `{ setup, run }` when it needs state
 * only a previous write can give it — the commit an autosave amends onto, the
 * notes a move moves. The setup runs *outside* the measured window and its own
 * calls are discarded, so the reading covers the operation and nothing else.
 */
async function measure(op) {
  if (typeof op === "function") return summarise(await log.around(op));
  const context = await op.setup();
  await log.skip();
  return summarise(await log.around(() => op.run(context)));
}

const out = { label: OUT_PATH ?? "stdout", app: APP, cold: {}, warm: {} };

await fetch(`${GH}/__reset?notes=40`, { method: "POST" });
await log.skip();

for (const name of COLD) {
  out.cold[name] = await measure(OPS[name]);
}

// Warm the routes and the caches, then measure everything in steady state.
await page(WORKSPACE)();
await page(`${WORKSPACE}/note/Note1.md`)();
await log.skip();

for (const [name, op] of Object.entries(OPS)) {
  out.warm[name] = await measure(op);
}

const json = JSON.stringify(out, null, 2);
if (OUT_PATH) {
  const { writeFileSync } = await import("node:fs");
  writeFileSync(OUT_PATH, `${json}\n`);
  console.log(`wrote ${OUT_PATH}`);
} else {
  console.log(json);
}
