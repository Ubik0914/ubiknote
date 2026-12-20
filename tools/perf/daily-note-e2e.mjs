// Today's note, from the outside: the button, the shortcut, and what happens
// when no format is configured yet.
//
//   tools/perf/serve.sh
//   node tools/perf/daily-note-e2e.mjs
//
// The parts worth checking by hand are the ones no unit test can see. The path
// is expanded against *this device's* clock, so the day in the URL has to be
// the browser's day and not the server's. And the first thing anybody does
// with the feature is press the button before configuring it, which should
// land them where it is configured rather than on a toast.
//
// Pass: the button is in the sidebar row; pressing it with nothing set opens
// Settings → Files; with a format set, both the button and ⌘⇧J go to today's
// path; and screenshots come out at both sizes.
import { signedInContext, chromium } from "./browser.mjs";

// Playwright is resolved the way browser.mjs resolves it (see its comment);
// only the device descriptors are needed here, for the phone screenshot.
const pw = await import(process.env.PLAYWRIGHT_MODULE ?? "playwright");
const devices = (pw.default ?? pw).devices;

const APP = process.env.APP ?? "http://127.0.0.1:3100";
const GH = process.env.GH ?? "http://127.0.0.1:7777";
const OUT = process.env.OUT ?? "tools/perf/.out";
const WS = `${APP}/workspace/testuser/notes`;
const FORMAT = "Journal/{{date:YYYY}}/{{date:YYYY-MM-DD}}.md";

const pad = (n) => String(n).padStart(2, "0");
const d = new Date();
const expected = `Journal/${d.getFullYear()}/${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(
  d.getDate(),
)}.md`;

let failures = 0;
const check = (name, ok, detail = "") => {
  console.log(`${ok ? "ok  " : "FAIL"} ${name}${detail ? ` — ${detail}` : ""}`);
  if (!ok) failures++;
};

/** Which settings category the rail is showing — the active one is the one
 *  carrying the selected-tab classes. */
const activeCategory = (page) =>
  page.evaluate(() => {
    const cats = [...document.querySelectorAll("[data-cat]")];
    const on = cats.find((b) => b.className.includes("md:bg-white"));
    return on?.getAttribute("data-cat") ?? null;
  });

const settingsJson = async () => {
  const res = await fetch(`${GH}/repos/testuser/notes/contents/.workspace-md/settings.json`);
  if (!res.ok) return null;
  const body = await res.json();
  return JSON.parse(Buffer.from(body.content, "base64").toString("utf-8"));
};

const { browser, ctx } = await signedInContext(APP);
const page = await ctx.newPage();
await page.goto(WS, { waitUntil: "networkidle" });

// 1. The button is there, with its label and its chord.
const daily = page.locator('[data-item="daily"] button');
await daily.waitFor({ state: "attached", timeout: 20_000 });
check("the daily button is in the sidebar row", await daily.isVisible());
console.log(`     label: ${JSON.stringify(await daily.getAttribute("title"))}`);

// 2. Nothing configured — pressing it opens where it is configured.
//    force: the hit target at the centre is the button's own <svg>, which the
//    hit-target check reports as an interception; a real pointer lands on it
//    and bubbles to the button.
await daily.click({ force: true });
const dialog = page.getByRole("dialog").first();
await dialog.waitFor({ state: "visible", timeout: 10_000 });
check(
  "with no format set, the button opens Settings → Files",
  (await activeCategory(page)) === "files",
  `category: ${await activeCategory(page)}`,
);

// 3. Configure it, and save. The save is the one that reaches the workspace —
//    in-dialog settings are committed by this button and nothing else.
const format = page.locator(`input[placeholder="${FORMAT}"]`);
await format.fill(FORMAT);
const save = dialog.locator("button", { hasText: /^(Save|Retry|保存)$/ }).last();
await save.click({ force: true });
for (let i = 0; i < 40; i++) {
  const stored = await settingsJson();
  if (stored?.dailyNotePath === FORMAT) break;
  await page.waitForTimeout(500);
}
check(
  "Save writes the format to the workspace",
  (await settingsJson())?.dailyNotePath === FORMAT,
  JSON.stringify(await settingsJson()),
);
await page.keyboard.press("Escape");

// 4. The button now goes to today's note.
await page.locator('[data-item="daily"] button').click({ force: true });
await page.waitForURL(/\/new\?/, { timeout: 15_000 });
const viaButton = decodeURIComponent(new URL(page.url()).search);
check("the button goes to today's path", viaButton.includes(expected), viaButton);

// 5. And so does the chord, from the workspace root.
await page.goto(WS, { waitUntil: "networkidle" });
await page.locator('[data-item="daily"] button').waitFor({ state: "visible" });
await page.keyboard.press("Meta+Shift+J");
await page.waitForURL(/\/new\?/, { timeout: 15_000 });
const viaChord = decodeURIComponent(new URL(page.url()).search);
check("⌘⇧J goes to today's path", viaChord.includes(expected), viaChord);

// 6. How it looks, at both sizes.
await page.goto(WS, { waitUntil: "networkidle" });
await page.waitForTimeout(800);
await page.screenshot({ path: `${OUT}/daily-desktop.png` });
await page.close();

const launch = await chromium();
const phoneBrowser = await launch.launch();
const phoneCtx = await phoneBrowser.newContext({
  ...devices["iPhone 13"],
  storageState: await ctx.storageState(),
});
const phone = await phoneCtx.newPage();
await phone.goto(WS, { waitUntil: "networkidle" });
// The row lives behind the hamburger at this width, and the row is the point:
// one more button is one more thing for it to fold into "⋯".
await phone.getByRole("button", { name: /sidebar|メニュー/i }).first().click({ force: true });
await phone.waitForTimeout(1500);
await phone.screenshot({ path: `${OUT}/daily-phone.png` });
await phoneBrowser.close();

await browser.close();
console.log(failures === 0 ? "\nall checks passed" : `\n${failures} check(s) failed`);
process.exit(failures === 0 ? 0 : 1);
