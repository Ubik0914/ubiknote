// Types, pauses, types, pauses — so two autosaves fire and the second amends
// the first — then checks what the history actually holds.
//
//   tools/perf/serve.sh
//   node tools/perf/autosave-rounds.mjs
//
// This is the acceptance check for anything touching lib/github/amend.ts. The
// amend sequence exists to coalesce consecutive autosaves into one commit
// (#369), and the ways it can go wrong are both invisible from a call count:
// it can stop amending and quietly stack a commit per idle pause, or it can
// amend with the wrong base and lose the newer text.
//
// Pass: every save 200, both lines in the file, and exactly one new commit.
import { appendLine, signedInContext } from "./browser.mjs";

const APP = process.env.APP ?? "http://127.0.0.1:3100";
const GH = process.env.GH ?? "http://127.0.0.1:7777";
const NOTE = process.env.PERF_NOTE ?? "Note3.md";
// The autosave debounce defaults to 5s (lib/websidian/settings-schema.ts), so
// each pause has to outlast it.
const PAUSE_MS = Number(process.env.PERF_PAUSE_MS ?? 8000);
const LINES = ["autosave line one", "autosave line two"];

const commitCount = async () =>
  fetch(`${GH}/repos/testuser/notes/commits?path=${NOTE}&per_page=30`)
    .then((r) => r.json())
    .then((d) => d.length);

const content = async () =>
  fetch(`${GH}/repos/testuser/notes/contents/${NOTE}`)
    .then((r) => r.json())
    .then((d) => Buffer.from(d.content, "base64").toString("utf-8"));

const before = await commitCount();

const { browser, ctx } = await signedInContext(APP);
const page = await ctx.newPage();

const saves = [];
page.on("response", async (res) => {
  if (res.request().method() !== "PUT") return;
  if (!res.url().includes("/api/github/file")) return;
  saves.push({ status: res.status(), body: (await res.text()).slice(0, 200) });
});

await page.goto(`${APP}/workspace/testuser/notes/note/${NOTE}?edit=1`, {
  waitUntil: "networkidle",
});
await page.waitForTimeout(1000);

for (const line of LINES) {
  await appendLine(page, line);
  await page.waitForTimeout(PAUSE_MS);
}

const after = await commitCount();
const text = await content();

console.log(
  JSON.stringify({ saves, commitsBefore: before, commitsAfter: after, content: text }, null, 2),
);

const allSaved = saves.length >= LINES.length && saves.every((s) => s.status === 200);
const everyLine = LINES.every((line) => text.includes(line));
// Two autosaves, one commit: that is the whole point of amending.
const coalesced = after - before === 1;
const pass = allSaved && everyLine && coalesced;

console.log(
  `\nsaves=${saves.length} all200=${allSaved} everyLine=${everyLine}` +
    ` newCommits=${after - before} (want 1)`,
);
console.log(pass ? "PASS" : "FAIL");

await browser.close();
process.exitCode = pass ? 0 : 1;
