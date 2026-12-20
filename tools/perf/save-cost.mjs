// What one manual save costs end to end, as a browser does it: the PUT plus
// whatever the client sets off afterwards.
//
//   tools/perf/serve.sh --latency 120
//   node tools/perf/save-cost.mjs
//
// measure.mjs can only see the save route's own calls. It cannot see a
// `router.refresh()`, because that is a second request the browser makes after
// the first one answers — and before P1-6 that second request re-ran the
// workspace layout and the note page, which was most of the cost of saving.
// Anything that moves work to or from the client needs this probe, not that one.
import { TraceLog } from "./trace-log.mjs";
import { appendLine, signedInContext } from "./browser.mjs";

const APP = process.env.APP ?? "http://127.0.0.1:3100";
const LOG = process.env.PERF_LOG ?? new URL(".out/server.log", import.meta.url).pathname;
const NOTE = process.env.PERF_NOTE ?? "Note7.md";

const log = new TraceLog(LOG);
const { browser, ctx } = await signedInContext(APP);
const page = await ctx.newPage();

await page.goto(`${APP}/workspace/testuser/notes/note/${NOTE}?edit=1`, {
  waitUntil: "networkidle",
});
await page.waitForTimeout(1500);
await appendLine(page, "edited by the save-cost probe");

// Everything up to here is setup; only the save itself is measured.
await log.skip();
const started = Date.now();
const traced = await log.around(async () => {
  await page.keyboard.press("Control+s");
  // Long enough for a refresh's own requests to arrive, if one happens.
  await page.waitForTimeout(3000);
  return { status: 200 };
});

console.log(
  JSON.stringify(
    {
      note: NOTE,
      wallMs: Date.now() - started,
      githubCalls: traced.calls.length,
      calls: traced.calls.map((c) => `${c.method} ${c.path}`),
      boundaries: traced.requests.map((q) => `${q.label}:${q.calls}`),
    },
    null,
    2,
  ),
);

await browser.close();
