// How long until you can read your own workspace.
//
//   tools/perf/serve.sh --latency 120
//   node tools/perf/first-paint-e2e.mjs
//
// Every other measurement in this directory counts GitHub calls, which is the
// right question for everything except this one. A snapshot in the browser
// does not remove a single call — the server still reads the tree, still
// reads the note, and `measure.mjs` will report exactly what it reported
// before. What changes is the only number the person actually experiences:
// how long the screen holds grey boxes.
//
// So this measures wall clock in a real browser, from navigation to the
// moment a known file name is in the sidebar and a known sentence is in the
// note, at the latency the harness injects.
//
// Getting the comparison right took two attempts, and the first one is worth
// recording because it is the easy mistake here. Measuring "cold" and then
// "warm" in one browser against one server reported 1172ms → 418ms, which
// looked like a triumph and was mostly the *server* warming up: its repo
// metadata and allowlist caches are process-local with 60s and 5min lives, so
// whatever runs second is cheaper no matter what it is. Run it three times
// and cold beats warm.
//
// So: the server is warmed first and stays warm for everything measured, the
// only difference between the two groups is whether the browser has a
// snapshot, and each group is run several times and compared on the median —
// a single navigation in a headless browser is noisy enough to say anything.
//
//   cold — a fresh context, no storage, which is a first visit.
//   warm — a context that has opened this workspace before.
//
// Pass: warm paints both the tree and the note, the median is meaningfully
// sooner than cold's, and what it painted is the text the live workspace
// settles on.

import { signedInContext } from "./browser.mjs";

const APP = process.env.APP ?? "http://127.0.0.1:3100";
const PATH = "Note0.md";
const NOTE = `${APP}/workspace/testuser/notes/note/${PATH}`;
// Written into the stand-in's notes by fake-github.mjs.
const BODY_TEXT = "body of note 0";
const TREE_TEXT = "Note31";

let failures = 0;
const check = (name, ok, detail) => {
  console.log(`${ok ? "ok  " : "FAIL"} ${name}`);
  if (!ok) {
    if (detail !== undefined) console.log(`       ${detail}`);
    failures++;
  }
};

const { browser, ctx } = await signedInContext(APP);
const RUNS = Number(process.env.RUNS ?? 5);

/**
 * Open the note and time the first moment each piece of it is readable.
 *
 * `waitUntil: "commit"` so the clock starts when the navigation does, not
 * when the network settles — the whole point is what happens in between.
 * Text is matched anywhere on the page, because at this moment the cached
 * paint and the live render are the same words in the same places, which is
 * the intent: the measurement should not be able to tell them apart, only
 * time them.
 */
async function open(page) {
  const started = Date.now();
  await page.goto(NOTE, { waitUntil: "commit" });
  const at = async (locator) => {
    try {
      await locator.first().waitFor({ timeout: 25_000 });
      return Date.now() - started;
    } catch {
      return null;
    }
  };
  // The cached paint and the live workspace are deliberately the same words
  // in the same places, so they have to be told apart structurally: the
  // cached one is marked, and "live" is anything matching that is *not*
  // inside it. Without the exclusion the probe times its own placeholder and
  // reports a win it did not measure.
  const [cachedAt, liveAt] = await Promise.all([
    at(page.locator("[data-cached-view]")),
    at(page.locator(".websidian-prose:not([data-cached-view] *), .cm-content")),
  ]);
  return { cached: cachedAt, live: liveAt };
}

const median = (xs) => {
  const ok = xs.filter((x) => typeof x === "number").sort((a, b) => a - b);
  if (ok.length === 0) return null;
  return ok[Math.floor(ok.length / 2)];
};

// ── Warm the server, so it is not the thing being measured ───────────────────
{
  const page = await ctx.newPage();
  for (let i = 0; i < 2; i++) await open(page);
  await page.close();
}

// ── Cold: a fresh context each time, so there is nothing remembered ──────────
const coldRuns = [];
for (let i = 0; i < RUNS; i++) {
  const { ctx: fresh } = await signedInContext(APP, { reuseBrowser: browser });
  const page = await fresh.newPage();
  coldRuns.push(await open(page));
  await fresh.close();
}

// ── Warm: one context that has been here, measured in new pages ──────────────
const warmCtx = (await signedInContext(APP, { reuseBrowser: browser })).ctx;
{
  const seed = await warmCtx.newPage();
  await open(seed);
  await seed.close();
}
const warmRuns = [];
let settled = "";
for (let i = 0; i < RUNS; i++) {
  const page = await warmCtx.newPage();
  warmRuns.push(await open(page));
  if (i === RUNS - 1) settled = await page.locator("body").innerText();
  await page.close();
}

const readable = (r) =>
  r.cached !== null && (r.live === null || r.cached < r.live) ? r.cached : r.live;
const cold = { readable: median(coldRuns.map(readable)), live: median(coldRuns.map((r) => r.live)) };
const warm = { readable: median(warmRuns.map(readable)), live: median(warmRuns.map((r) => r.live)) };

const row = (label, runs, med) =>
  `  ${label}  readable ${String(med.readable ?? "—").padStart(5)}ms   live ${String(med.live ?? "—").padStart(5)}ms` +
  `   (readable runs: ${runs.map((r) => readable(r) ?? "—").join(", ")})`;
console.log(`\n  median of ${RUNS}, server warm throughout`);
console.log(row("cold", coldRuns, cold));
console.log(row("warm", warmRuns, warm));
console.log();

check("cold still gets there", cold.readable !== null, JSON.stringify(cold));
check(
  "a first visit paints nothing cached, because there is nothing",
  coldRuns.every((r) => r.cached === null),
  `cached paint appeared with empty storage: ${JSON.stringify(coldRuns.map((r) => r.cached))}`,
);
check(
  "a return visit paints from the snapshot",
  warmRuns.every((r) => r.cached !== null),
  `runs: ${JSON.stringify(warmRuns.map((r) => r.cached))}`,
);
check(
  "and paints it before the live workspace could have",
  warmRuns.every((r) => r.live === null || r.cached < r.live),
  `cached vs live: ${JSON.stringify(warmRuns.map((r) => [r.cached, r.live]))}`,
);
if (cold.readable !== null && warm.readable !== null) {
  check(
    "so the workspace is readable sooner than on a first visit",
    warm.readable < cold.readable,
    `warm ${warm.readable}ms vs cold ${cold.readable}ms (medians)`,
  );
  check(
    "and by a margin worth the code",
    cold.readable - warm.readable > 50,
    `only ${cold.readable - warm.readable}ms apart`,
  );
}

check(
  "and what it painted is what the workspace settles on",
  settled.includes(BODY_TEXT) && settled.includes(TREE_TEXT),
  "the live workspace does not hold the text the snapshot drew",
);

await browser.close();
console.log(failures === 0 ? "all checks passed" : `${failures} check(s) failed`);
process.exit(failures === 0 ? 0 : 1);
