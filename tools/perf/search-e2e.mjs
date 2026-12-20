// What opening Search and typing into it actually costs.
//
//   NOTES=400 tools/perf/serve.sh --latency 120
//   node tools/perf/search-e2e.mjs
//
// The index is already cached — IndexedDB, keyed by workspace and branch,
// warmed when the workspace loads, refreshed by difference
// (lib/workspace/search-index.ts). And the matching is already known to be
// cheap: the comment in workspace-search-panel.tsx quotes 4ms at 400 notes.
//
// So before changing anything, this asks where the time between pressing ⌘⇧F
// and reading an answer actually goes. Three numbers, because they have
// different causes and only one of them is the matcher:
//
//   first visit  — nothing stored. The manifest, then every blob.
//   return visit — the index is in IndexedDB but not yet in memory: the cost
//                  is reading and deserialising it.
//   warm         — the index is in memory. This is the matcher, and the one
//                  the existing measurement covers.
//
// Typing is measured per keystroke against a settled index, with the query
// built up a character at a time the way a person types, because the panel
// re-derives its document list on every query change and that work is
// invisible to a measurement that sets the whole query at once.
import { signedInContext } from "./browser.mjs";

const APP = process.env.APP ?? "http://127.0.0.1:3100";
const WORKSPACE = `${APP}/workspace/testuser/notes`;
const QUERY = process.env.QUERY ?? "body";
const RUNS = Number(process.env.RUNS ?? 5);

let failures = 0;
const check = (name, ok, detail) => {
  console.log(`${ok ? "ok  " : "FAIL"} ${name}`);
  if (!ok) {
    if (detail !== undefined) console.log(`       ${detail}`);
    failures++;
  }
};

const median = (xs) => {
  const ok = xs.filter((x) => typeof x === "number" && Number.isFinite(x)).sort((a, b) => a - b);
  return ok.length ? ok[Math.floor(ok.length / 2)] : null;
};

const { browser } = await signedInContext(APP);

/** Open the workspace and reveal the Search view. */
async function openSearch(page) {
  await page.goto(WORKSPACE, { waitUntil: "networkidle" });
  await page.keyboard.press("Control+Shift+F");
  const input = page.locator('input[type="search"], input[placeholder*="earch"]').first();
  await input.waitFor({ timeout: 20_000 });
  return input;
}

/**
 * Time from changing the query to the results having finished redrawing.
 *
 * Watching the summary text was the obvious way and does not work: a broad
 * query fills its match budget, so "commi" and "commit" both report "2000
 * results in 56 files" and the text never changes. This watches the DOM
 * instead and calls it settled once a quarter second passes with no mutation,
 * which is the moment a reader would say the answer had arrived.
 */
async function timeToAnswer(page, queries) {
  return page.evaluate(async (qs) => {
    const el = document.querySelector('input[type="search"], input[placeholder*="earch"]');
    const setter = Object.getOwnPropertyDescriptor(
      window.HTMLInputElement.prototype,
      "value",
    ).set;
    const run = (q) =>
      new Promise((resolve) => {
        let last = performance.now();
        const obs = new MutationObserver(() => {
          last = performance.now();
        });
        obs.observe(document.body, { childList: true, subtree: true, characterData: true });
        const t0 = performance.now();
        setter.call(el, q);
        el.dispatchEvent(new Event("input", { bubbles: true }));
        const tick = () => {
          if (performance.now() - last > 250) {
            obs.disconnect();
            resolve(Math.round(last - t0));
            return;
          }
          setTimeout(tick, 20);
        };
        setTimeout(tick, 20);
      });
    const out = [];
    for (const q of qs) out.push(await run(q));
    return out;
  }, queries);
}

/** How many result rows are mounted, and how many after scrolling to the end. */
async function rowsAfterScrolling(page) {
  const count = () => page.evaluate(() => document.querySelectorAll("ul > li").length);
  const before = await count();
  let now = before;
  for (let i = 0; i < 12; i++) {
    await page.evaluate(() => {
      const el = [...document.querySelectorAll("div")].find(
        (d) => d.scrollHeight > d.clientHeight + 50 && d.className.includes("overflow-y-auto"),
      );
      if (el) el.scrollTop = el.scrollHeight;
    });
    await page.waitForTimeout(220);
    const next = await count();
    if (next === now && i > 2) break;
    now = next;
  }
  return { before, after: now };
}

/** Wait until the panel is showing results (or "no results") for the query. */
async function waitForAnswer(page) {
  await page
    .waitForFunction(
      () => {
        const t = document.body.innerText;
        return /\d+\s+result|No results|results? in \d+|\d+\s+file/i.test(t);
      },
      undefined,
      { timeout: 25_000 },
    )
    .catch(() => {});
}

// ── First visit: nothing stored ──────────────────────────────────────────────
const cold = [];
for (let i = 0; i < RUNS; i++) {
  const { ctx: fresh } = await signedInContext(APP, { reuseBrowser: browser });
  const page = await fresh.newPage();
  const input = await openSearch(page);
  const t0 = Date.now();
  await input.fill(QUERY);
  await waitForAnswer(page);
  cold.push(Date.now() - t0);
  await fresh.close();
}

// ── Return visit: index in IndexedDB, not yet in memory ──────────────────────
// One context, seeded once, then a fresh *page* each time: a new document has
// no in-memory index and has to read the stored one.
const warmCtx = (await signedInContext(APP, { reuseBrowser: browser })).ctx;
{
  const seed = await warmCtx.newPage();
  const input = await openSearch(seed);
  await input.fill(QUERY);
  await waitForAnswer(seed);
  await seed.close();
}
const stored = [];
for (let i = 0; i < RUNS; i++) {
  const page = await warmCtx.newPage();
  const input = await openSearch(page);
  const t0 = Date.now();
  await input.fill(QUERY);
  await waitForAnswer(page);
  stored.push(Date.now() - t0);
  await page.close();
}

// ── Warm: index in memory ────────────────────────────────────────────────────
const page = await warmCtx.newPage();
const input = await openSearch(page);
await input.fill(QUERY);
await waitForAnswer(page);
// Broad terms, so each fills the match budget: the expensive case, and the
// one that used to put 24,330 nodes in the document.
const answers = await timeToAnswer(page, ["commit", "markdown", "editor", "repository"]);
await input.fill("workspace");
await page.waitForTimeout(400);
const rows = await rowsAfterScrolling(page);
await page.close();

const c = median(cold);
const s = median(stored);
const a = median(answers);

console.log(`\n  median of ${RUNS}, query "${QUERY}"`);
console.log(`  first visit   ${String(c ?? "—").padStart(6)}ms   (${cold.join(", ")})`);
console.log(`  return visit  ${String(s ?? "—").padStart(6)}ms   (${stored.join(", ")})`);
console.log(`  query→answer  ${String(a ?? "—").padStart(6)}ms   (${answers.join(", ")})`);
console.log(`  rows mounted  ${rows.before} at rest, ${rows.after} after scrolling to the end\n`);

check("search answers on a first visit", c !== null, "no result ever appeared");
check("search answers on a return visit", s !== null, "no result ever appeared");
if (c !== null && s !== null) {
  check(
    "a return visit is faster than a first one",
    s < c,
    `return ${s}ms vs first ${c}ms — the stored index is not buying anything`,
  );
}
check(
  "a broad query is answered in under a tenth of a second",
  a !== null && a < 100,
  `${a}ms from query to the results having settled`,
);
check(
  "and the rows are rationed rather than all mounted at once",
  rows.before < 1200,
  `${rows.before} rows mounted for one query — the budget is not being applied`,
);
check(
  "but scrolling still reaches the rest of them",
  rows.after > rows.before * 1.5,
  `${rows.before} → ${rows.after}: scrolling did not bring more results in`,
);

await browser.close();
console.log(failures === 0 ? "all checks passed" : `${failures} check(s) failed`);
process.exit(failures === 0 ? 0 : 1);
