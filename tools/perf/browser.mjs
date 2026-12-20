// Shared setup for the probes that need a real browser.
//
// Playwright is not a dependency of this app — it is only needed by three
// scripts in this directory, and adding it to package.json would put a browser
// download in everyone's install. So it is resolved at runtime, from the
// project if it happens to be there and otherwise from wherever
// PLAYWRIGHT_MODULE points:
//
//   npm i -g playwright            # then nothing else to set
//   PLAYWRIGHT_MODULE=/path/to/playwright/index.js node tools/perf/save-cost.mjs
import { sessionCookie } from "./session.mjs";

export async function chromium() {
  const candidates = [
    process.env.PLAYWRIGHT_MODULE,
    "playwright",
    // Where a global `npm i -g playwright` lands on a default Node install.
    `${process.execPath.replace(/\/bin\/node$/, "")}/lib/node_modules/playwright/index.js`,
  ].filter(Boolean);
  for (const candidate of candidates) {
    try {
      const mod = await import(candidate);
      return (mod.default ?? mod).chromium;
    } catch {
      // Try the next one.
    }
  }
  throw new Error(
    "tools/perf: playwright not found. `npm i -g playwright`, or set PLAYWRIGHT_MODULE to its index.js",
  );
}

/**
 * A browser context already carrying the forged session, so a page opens
 * signed in. The cookie has to be registered against the host the app is
 * served on, which is why APP is parsed rather than assumed.
 */
export async function signedInContext(app, { reuseBrowser } = {}) {
  // `reuseBrowser` is for a probe that needs several independent contexts —
  // measuring a cold visit against a warm one means separate storage, and
  // separate storage is a context, not a browser. Launching one browser per
  // context works and costs a second each time, which adds up in a loop.
  const browser = reuseBrowser ?? (await (await chromium()).launch());
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const cookie = await sessionCookie();
  const [name, value] = cookie.split(/=(.*)/s);
  await ctx.addCookies([
    {
      name,
      value,
      domain: new URL(app).hostname,
      path: "/",
      httpOnly: true,
      secure: false,
    },
  ]);
  return { browser, ctx };
}

/** Clicks into the CodeMirror buffer and appends a line at the end. */
export async function appendLine(page, text) {
  const editor = page.locator(".cm-content");
  await editor.waitFor({ state: "visible", timeout: 15_000 });
  await editor.click();
  await page.keyboard.press("Control+End");
  await page.keyboard.type(`\n${text}`);
}
