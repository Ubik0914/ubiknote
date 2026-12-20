// A workspace with nothing in it.
//
//   tools/perf/serve.sh            # reseed before each run: it commits
//   node tools/perf/empty-repo-e2e.mjs
//
// A repository that has never been committed to answers a tree read with 409
// and "Git Repository is empty", and that sentence used to be the whole
// screen — a red box and a link back out. The thing it was missing is the
// thing this app makes, so the test is that the screen offers to make it and
// that pressing the offer works: the first note is also the first commit, and
// until it exists there is no branch for anything else to read.
//
// Pass: the screen is the offer and not the error; the button writes; and what
// it writes is a note the editor opens.
import { signedInContext } from "./browser.mjs";

const APP = process.env.APP ?? "http://127.0.0.1:3100";
const GH = process.env.GH ?? "http://127.0.0.1:7777";
const OUT = process.env.OUT ?? "tools/perf/.out";
const EMPTY = `${APP}/workspace/testuser/empty`;

let failures = 0;
const check = (name, ok, detail = "") => {
  console.log(`${ok ? "ok  " : "FAIL"} ${name}${detail ? ` — ${detail}` : ""}`);
  if (!ok) failures++;
};

const { browser, ctx } = await signedInContext(APP);
const page = await ctx.newPage();
await page.setViewportSize({ width: 1000, height: 800 });
await page.goto(EMPTY, { waitUntil: "networkidle" });
await page.waitForTimeout(1200);

const text = async () => (await page.locator("body").innerText()).replace(/\s+/g, " ");
const screen = await text();
check(
  "the raw GitHub sentence is not the screen",
  !/Git Repository is empty/i.test(screen),
  screen.slice(0, 160),
);
check(
  "…the screen offers to make the first note",
  /first note|最初のノート/i.test(screen),
  screen.slice(0, 160),
);
await page.screenshot({ path: `${OUT}/empty-repo.png` });

// The offer, taken.
const button = page.getByRole("button", { name: /first note|最初のノート/i });
check("there is a button to press", (await button.count()) > 0);
await button.first().click();
await page.waitForURL(/\/note\//, { timeout: 20_000 });
await page.locator(".cm-content").waitFor({ state: "visible", timeout: 20_000 });
check(
  "pressing it lands in the editor on the note it made",
  /\/note\//.test(page.url()) && /edit=1/.test(page.url()),
  page.url(),
);

// And the repository has it — the first commit exists, which is what gives
// everything else a branch to read.
const tree = await fetch(`${GH}/repos/testuser/empty/git/trees/main`);
const body = await tree.json();
check(
  "the repository now holds exactly that one note",
  tree.status === 200 && body.tree?.length === 1 && /\.md$/.test(body.tree[0].path),
  JSON.stringify({ status: tree.status, paths: body.tree?.map((t) => t.path) }),
);
await page.screenshot({ path: `${OUT}/empty-repo-after.png` });

await browser.close();
console.log(failures === 0 ? "\nall checks passed" : `\n${failures} check(s) failed`);
process.exit(failures === 0 ? 0 : 1);
