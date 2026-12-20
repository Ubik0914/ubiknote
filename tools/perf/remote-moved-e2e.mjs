// Somebody else writes to the note you have open, in the real app.
//
//   tools/perf/serve.sh
//   node tools/perf/remote-moved-e2e.mjs
//
// The unit tests cover the two halves separately: when `reconcileBase` holds
// its ground rather than adopting (lib/workspace/note-base.test.ts), and when
// the poll spends a request (components/use-note-freshness.test.tsx). Neither
// can see the thing that matters here, which is whether any of it reaches the
// screen. Every one of these would pass with the pill never rendered, the
// endpoint answering the wrong note, or the reload wiring dropped — the hook
// would still be called, and the decision would still be the right one.
//
// So the write is a real `contents` PUT to the stand-in GitHub, which is what
// another device or an MCP connector does, and everything after it is read off
// the page.
//
// The one thing skipped is the 60-second wait. The hook polls on a timer *and*
// the moment the tab becomes visible, so dispatching `visibilitychange` asks
// now — the same code path, the same endpoint, the same reconciliation, minus
// the clock the unit tests already drive.
//
// A page load is what this feature exists to avoid, so a marker is left on
// `window` and checked afterwards: a navigation would wipe it, and that is the
// only way to tell a content swap from a reload that happens to look like one.
//
// Pass: an edited buffer is never overwritten, is told that it is behind, can
// take the other version without a page load, and can get its own words back.
import { signedInContext } from "./browser.mjs";

const APP = process.env.APP ?? "http://127.0.0.1:3100";
const GH = process.env.GH ?? "http://127.0.0.1:7777";
const PATH = "Note0.md";
const NOTE = `${APP}/workspace/testuser/notes/note/${PATH}`;

const MINE = "my unsaved sentence";
const THEIRS = "# Note0\n\nwritten from somewhere else.\n";

let failures = 0;
const check = (name, ok, detail) => {
  console.log(`${ok ? "ok  " : "FAIL"} ${name}`);
  if (!ok) {
    if (detail !== undefined) console.log(`       ${detail}`);
    failures++;
  }
};

/** Write the note the way another client would: a guarded contents PUT. */
async function writeElsewhere(body) {
  const cur = await fetch(
    `${GH}/repos/testuser/notes/contents/${PATH}`,
  ).then((r) => (r.ok ? r.json() : null));
  const res = await fetch(`${GH}/repos/testuser/notes/contents/${PATH}`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      message: "from another device",
      content: Buffer.from(body, "utf-8").toString("base64"),
      sha: cur?.sha,
    }),
  });
  if (!res.ok) throw new Error(`stand-in GitHub refused the write: ${res.status}`);
}

/** Ask the freshness poll to run now instead of waiting out its interval. */
async function pollNow(page) {
  await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
  await page.waitForTimeout(1200);
}

const { browser, ctx } = await signedInContext(APP);
const page = await ctx.newPage();

// ── A note being read comes forward on its own ───────────────────────────────
await page.goto(NOTE, { waitUntil: "networkidle" });
await page.locator(".websidian-prose, .cm-content").first().waitFor({ timeout: 20_000 });
await page.evaluate(() => { window.__probe = "alive"; });

await writeElsewhere(THEIRS);
await pollNow(page);

const readBody = await page.locator("body").innerText();
check(
  "a note with nothing to lose takes the new version without being asked",
  readBody.includes("written from somewhere else"),
  "the remote version never appeared",
);
check(
  "and does not offer a reload it does not need",
  !readBody.includes("Updated elsewhere"),
  "the offer appeared for a clean buffer",
);
check(
  "and did it without a page load",
  (await page.evaluate(() => window.__probe)) === "alive",
  "the window was replaced, so this was a navigation",
);

// ── A note being edited is not overwritten, and is told ──────────────────────
await page.goto(`${NOTE}?edit=1`, { waitUntil: "networkidle" });
const content = page.locator(".cm-content");
await content.waitFor({ state: "visible", timeout: 20_000 });
await content.click();
await page.keyboard.press("Control+End");
await page.keyboard.type(`\n${MINE}`);
await page.waitForTimeout(200);
await page.evaluate(() => { window.__probe = "alive"; });

await writeElsewhere("# Note0\n\na second write from elsewhere.\n");
await pollNow(page);

check(
  "an edited buffer keeps its own words",
  (await content.innerText()).includes(MINE),
  "the unsaved edit was replaced by the remote version",
);
const offer = page.getByText("Updated elsewhere", { exact: false });
const offered = await offer.isVisible().catch(() => false);
check(
  "and is told the remote moved",
  offered,
  "nothing on screen said the note had changed",
);
check(
  "without a page load",
  (await page.evaluate(() => window.__probe)) === "alive",
  "the window was replaced, so this was a navigation",
);

// ── Nothing is blocked while the offer is up ─────────────────────────────────
await content.click();
await page.keyboard.press("Control+End");
await page.keyboard.type("!");
await page.waitForTimeout(150);
check(
  "and can still be typed into while the offer is up",
  (await content.innerText()).includes(`${MINE}!`),
  "the offer swallowed input, which is what a dialog would have done",
);

// ── Pressing reload swaps the content, not the page ──────────────────────────
// Everything below presses the offer's button, so without an offer there is
// nothing to press. Reported as failures and skipped rather than waited on:
// a probe whose red is a 30-second click timeout tells you less than one that
// names what is missing, and takes half a minute longer to say it.
if (!offered) {
  for (const name of [
    "reload brings in the other version",
    "reload replaces nothing but the content",
    "and the offer goes once it has been answered",
    "reload offers Undo rather than asking first",
    "Undo restores the words it took",
  ]) {
    check(name, false, "skipped: the offer never appeared");
  }
  await browser.close();
  console.log(`\n${failures} check(s) failed`);
  process.exit(1);
}

await page.getByRole("button", { name: "Reload", exact: true }).click();
await page.waitForTimeout(1500);

check(
  "reload brings in the other version",
  (await content.innerText()).includes("a second write from elsewhere"),
  "the editor did not take the remote version",
);
check(
  "reload replaces nothing but the content",
  (await page.evaluate(() => window.__probe)) === "alive",
  "the window was replaced, so this reloaded the page",
);
check(
  "and the offer goes once it has been answered",
  !(await offer.isVisible().catch(() => false)),
  "the offer stayed up after being acted on",
);

// ── Undo gives the words back ────────────────────────────────────────────────
// Scoped to the toast: "Undo" also names the editor toolbar's own button, and
// an unscoped lookup matches both and resolves to neither.
const undo = page
  .locator('[role="status"]')
  .getByRole("button", { name: "Undo", exact: true });
check(
  "reload offers Undo rather than asking first",
  await undo.isVisible().catch(() => false),
  "no Undo was offered, so the edit is gone for good",
);
if (await undo.isVisible().catch(() => false)) {
  await undo.click();
  await page.waitForTimeout(800);
  check(
    "Undo restores the words it took",
    (await content.innerText()).includes(MINE),
    "Undo did not bring the unsaved edit back",
  );
}

await browser.close();
console.log(failures === 0 ? "\nall checks passed" : `\n${failures} check(s) failed`);
process.exit(failures === 0 ? 0 : 1);
