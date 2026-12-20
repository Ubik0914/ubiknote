// Loads the workspace and a note and reports any client-side error, so a
// hydration mismatch introduced by moving work off the server shows up as a
// line of output rather than as a subtly re-rendered page nobody notices.
//
//   tools/perf/serve.sh
//   node tools/perf/client-errors.mjs
//
// Run it on the commit being changed *and* on the one before. React's
// production errors are minified numbers, and the only way to read one is to
// know whether it was already there — a count on its own says nothing.
import { signedInContext } from "./browser.mjs";

const APP = process.env.APP ?? "http://127.0.0.1:3100";
const PATHS = [
  "/workspace/testuser/notes",
  "/workspace/testuser/notes/note/Note5.md",
  "/workspace/testuser/notes/note/Note5.md?edit=1",
];

const { browser, ctx } = await signedInContext(APP);
let total = 0;

for (const path of PATHS) {
  const page = await ctx.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(String(e).split("\n")[0]));
  page.on("console", (m) => {
    if (m.type() === "error") errors.push(`console: ${m.text().slice(0, 160)}`);
  });
  await page.goto(`${APP}${path}`, { waitUntil: "networkidle" });
  await page.waitForTimeout(1500);
  console.log(`${path} → ${errors.length === 0 ? "clean" : `${errors.length} error(s)`}`);
  for (const e of errors) console.log(`   ${e}`);
  total += errors.length;
  await page.close();
}

await browser.close();
console.log(`\n${total} error(s) in total`);
