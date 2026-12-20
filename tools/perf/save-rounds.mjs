// Saves the same note three times in a row, with no page load in between, and
// reports every write the app made and what the repository ended up holding.
//
//   tools/perf/serve.sh
//   node tools/perf/save-rounds.mjs
//
// This is the acceptance check for anything touching the save guard. Saving
// relocks to read mode (readAfterSave), so each round re-enters the editor
// with the E key (read → edit) rather than navigating — which is
// what makes it a real test: the buffer stays mounted across all three saves,
// and the blob and commit SHAs the next save is guarded by have to come from
// the previous save's own response. If they go stale, the second write is a
// 409 and the third never lands.
//
// Pass: three 200s, no conflict, and all three lines in the file in order.
import { appendLine, signedInContext } from "./browser.mjs";

const APP = process.env.APP ?? "http://127.0.0.1:3100";
const GH = process.env.GH ?? "http://127.0.0.1:7777";
const NOTE = process.env.PERF_NOTE ?? "Note5.md";
const ROUNDS = ["first manual save", "second manual save", "third manual save"];

const { browser, ctx } = await signedInContext(APP);
const page = await ctx.newPage();

const writes = [];
page.on("response", async (res) => {
  if (res.request().method() === "GET") return;
  const url = res.url();
  if (!url.includes("/api/github/") && !url.includes("/api/workspace/")) return;
  let body = "";
  try {
    body = (await res.text()).slice(0, 200);
  } catch {
    body = "<unreadable>";
  }
  writes.push({ method: res.request().method(), url: url.replace(APP, ""), status: res.status(), body });
});
const pageErrors = [];
page.on("pageerror", (e) => pageErrors.push(String(e).split("\n")[0]));

await page.goto(`${APP}/workspace/testuser/notes/note/${NOTE}?edit=1`, {
  waitUntil: "networkidle",
});

for (const [i, text] of ROUNDS.entries()) {
  if (i > 0) {
    await page.keyboard.press("e"); // read → edit, in place
    await page.waitForTimeout(500);
  }
  await appendLine(page, text);
  await page.keyboard.press("Control+s");
  await page.waitForTimeout(2500);
}

const conflictsShown = await page
  .locator("text=/conflict|stale|does not match|Failed to save/i")
  .count();

const saves = writes.filter((w) => w.url.startsWith("/api/github/file"));
const content = await fetch(`${GH}/repos/testuser/notes/contents/${NOTE}`)
  .then((r) => r.json())
  .then((d) => Buffer.from(d.content, "base64").toString("utf-8"));

const landed = ROUNDS.every((line) => content.includes(line));
const inOrder = ROUNDS.map((line) => content.indexOf(line)).every(
  (at, i, all) => at >= 0 && (i === 0 || at > all[i - 1]),
);
const pass =
  saves.length === ROUNDS.length &&
  saves.every((s) => s.status === 200) &&
  conflictsShown === 0 &&
  landed &&
  inOrder;

console.log(JSON.stringify({ saves, conflictsShown, pageErrors, content }, null, 2));
console.log(pass ? "\nPASS" : "\nFAIL");

await browser.close();
process.exitCode = pass ? 0 : 1;
