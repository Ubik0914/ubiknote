// The note's arranged row on a desktop, where it is the top of the page
// rather than a pill under the note.
//
//   tools/perf/serve.sh
//   node tools/perf/note-toolbar-e2e.mjs
//
// Three things here cannot be seen from a unit test. The row must not be drawn
// beside the sidebar's — `search` and `board` are at home on both lines out of
// the box, so a mistake here shows them twice, 200px apart, to everybody.
// Pressing a view has to hand over: it opens the sidebar, which is the row
// this one stands in for. And the fold has to not misfire: the row has no
// width of its own here, so measuring its own box makes folding feed itself
// (fold one, the row narrows, fold the next) until three buttons are left on a
// 1600px screen.
//
// Pass: nothing arranged shows while the sidebar is open; the row is there
// when it is shut; every button of a full row is drawn at every desktop width;
// and a view press opens the sidebar and takes the row away with it.
import { signedInContext } from "./browser.mjs";

const APP = process.env.APP ?? "http://127.0.0.1:3100";
const OUT = process.env.OUT ?? "tools/perf/.out";
const NOTE = `${APP}/workspace/testuser/notes/note/Note0.md`;
const EVERYTHING =
  "files,search,board,new-note,daily,new-folder,toggle-all,refresh,more";

let failures = 0;
const check = (name, ok, detail = "") => {
  console.log(`${ok ? "ok  " : "FAIL"} ${name}${detail ? ` — ${detail}` : ""}`);
  if (!ok) failures++;
};

/**
 * What the cluster's arranged row is drawing, or null when it is not there.
 * Found by its own "⋯" measurer, which is the round one — the sidebar's row is
 * still in the DOM behind a zero-width column and has a square one.
 */
const clusterRow = (page) =>
  page.evaluate(() => {
    const row = document.querySelector('[data-toolbar="arranged"]');
    if (!row) return null;
    const measurer = row.querySelector("[data-more]")?.parentElement;
    return [...row.children]
      .filter((child) => child !== measurer)
      .map(
        (child) =>
          // A button of its own, or the wrapper the "⋯" menu comes in.
          child.getAttribute("aria-label") ??
          child.querySelector("button")?.getAttribute("aria-label") ??
          null,
      );
  });

const sidebarShut = async (page) =>
  (await page.getByRole("button", { name: /close the sidebar|close sidebar/i }).count()) === 0;

const { browser, ctx } = await signedInContext(APP);
const page = await ctx.newPage();
await page.setViewportSize({ width: 1280, height: 900 });
await page.goto(NOTE, { waitUntil: "networkidle" });
await page.waitForTimeout(1200);

// 1. Sidebar open: its row is the one showing, and this one is not.
check("with the sidebar open the cluster has no arranged row", (await clusterRow(page)) === null);

// 2. Shut: the row arrives with what the note's line holds.
const toggle = () =>
  page.getByRole("button", { name: /sidebar/i }).first().click({ force: true });
await toggle();
await page.waitForTimeout(800);
const shut = await clusterRow(page);
check(
  "shut, the note's row is drawn in its place",
  Array.isArray(shut) && shut.length === 2,
  JSON.stringify(shut),
);
await page.screenshot({ path: `${OUT}/note-toolbar-shut.png` });

// 3. A view hands over to the sidebar it stands in for.
await page.evaluate(() => {
  const row = document.querySelector('[data-toolbar="arranged"]');
  [...row.querySelectorAll("button")]
    .find((b) => /search/i.test(b.getAttribute("aria-label") ?? ""))
    ?.click();
});
await page.waitForTimeout(900);
check(
  "pressing a view opens the sidebar and takes the row with it",
  !(await sidebarShut(page)) && (await clusterRow(page)) === null,
);

// 4. Everything on the note's line: all of it is drawn, at every width the
//    cluster is shown at. Folding here would be the measurement feeding itself.
await page.evaluate((line) => {
  localStorage.setItem("websidian:noteToolbar", line);
  localStorage.setItem("websidian:noteToolbar:base", "");
}, EVERYTHING);
for (const width of [768, 1280, 1600]) {
  await page.setViewportSize({ width, height: 900 });
  await page.goto(NOTE, { waitUntil: "networkidle" });
  await page.waitForTimeout(1200);
  if (!(await sidebarShut(page))) {
    await toggle();
    await page.waitForTimeout(800);
  }
  const drawn = await clusterRow(page);
  check(
    `a full row draws all of itself at ${width}px`,
    Array.isArray(drawn) && drawn.length === 8,
    JSON.stringify(drawn),
  );
  if (width === 1280) await page.screenshot({ path: `${OUT}/note-toolbar-full.png` });
}


// 5. The note's own controls — Export, Save, the way out of edit mode — are
//    drawn by the same component as the row beside them, so they are the same
//    shape rather than two sets of classes kept in step by hand. Read back as
//    geometry, which is the thing that would drift.
const shape = (label) =>
  page.evaluate((want) => {
    const el = [...document.querySelectorAll("button[aria-label]")].find(
      (b) => (b.getAttribute("aria-label") ?? "").startsWith(want) && b.getBoundingClientRect().width > 0,
    );
    if (!el) return null;
    const r = el.getBoundingClientRect();
    const css = getComputedStyle(el);
    return {
      size: `${Math.round(r.width)}x${Math.round(r.height)}`,
      round: css.borderRadius,
      disabled: el.disabled,
      // Only the tinted and filled ones paint a background of their own.
      filled: css.backgroundColor !== "rgba(0, 0, 0, 0)",
    };
  }, label);

await page.setViewportSize({ width: 1280, height: 900 });
await page.goto(NOTE, { waitUntil: "networkidle" });
await page.waitForTimeout(1000);
const exported = await shape("Export");
check(
  "Export is the same round 28px button as the arranged ones",
  // `rounded-full` resolves to a radius larger than the button, so "round"
  // is "at least half of it" rather than a number to match.
  exported?.size === "28x28" &&
    Number.parseFloat(exported?.round ?? "0") >= 14 &&
    !exported?.filled,
  JSON.stringify(exported),
);
check("…and Save is greyed while there is nothing to save", (await shape("Save"))?.disabled === true);
check("…and the pen is plain while reading", (await shape("Switch to edit"))?.filled === false);

await page.goto(`${NOTE}?edit=1`, { waitUntil: "networkidle" });
await page.locator(".cm-content").waitFor({ state: "visible", timeout: 20_000 });
await page.waitForTimeout(600);
const back = await shape("Switch to read");
check(
  "the way back out is tinted while editing",
  back?.size === "28x28" && back?.filled === true,
  JSON.stringify(back),
);
await page.screenshot({ path: `${OUT}/note-actions-edit.png`, clip: { x: 255, y: 0, width: 400, height: 90 } });

// 6. A draft: the Save that creates the note is the filled one, and Cancel is
//    beside it.
// Plain `/new`, not the quick-capture one: a note that still has to be named
// is the case that shows Cancel and the Save that creates.
await page.goto(`${APP}/workspace/testuser/notes/new`, { waitUntil: "networkidle" });
await page.locator(".cm-content").waitFor({ state: "visible", timeout: 20_000 });
await page.waitForTimeout(800);
const draftSave = await shape("Save");
check("a draft's Save is the filled one", draftSave?.filled === true, JSON.stringify(draftSave));
check("…with Cancel beside it", (await shape("Cancel")) !== null);
await page.screenshot({ path: `${OUT}/note-actions-draft.png`, clip: { x: 255, y: 0, width: 400, height: 90 } });

// 7. The phone. Export is a button of the row now, not a menu holding one
//    entry, and nothing is left for a "⋯" to open while the row fits.
await page.setViewportSize({ width: 390, height: 844 });
// Back to the row as it ships. Step 4 put every button on it, which a phone
// cannot fit — and a "⋯" holding what did not fit is the right answer there.
await page.evaluate(() => {
  localStorage.removeItem("websidian:noteToolbar");
  localStorage.setItem("websidian:noteToolbar:base", "");
});
await page.goto(NOTE, { waitUntil: "networkidle" });
await page.waitForTimeout(1200);
const bar = await page.evaluate(() =>
  [...document.querySelectorAll("button[aria-label]")]
    .filter((b) => {
      // On screen, in the bottom strip, and actually the thing at that spot —
      // the closed drawer's buttons are laid out too, just pushed off to the
      // side, and a rect alone cannot tell them from these.
      const r = b.getBoundingClientRect();
      if (r.width === 0 || r.top < innerHeight - 140) return false;
      if (r.left < 0 || r.right > innerWidth) return false;
      const hit = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
      return !!hit && b.contains(hit);
    })
    .map((b) => b.getAttribute("aria-label")),
);
check("the phone's row carries Export itself", bar.includes("Export"), JSON.stringify(bar));
check("…and has no ⋯ while it fits", !bar.includes("More actions"), JSON.stringify(bar));
await page.screenshot({ path: `${OUT}/note-actions-phone.png` });

// 8. And 「その他」 is gone from the list the reader arranges.
await page.setViewportSize({ width: 1280, height: 900 });
await page.goto(NOTE, { waitUntil: "networkidle" });
await page.waitForTimeout(800);
const pool = await page.evaluate(async () => {
  const open = [...document.querySelectorAll("button")].find((b) =>
    /settings/i.test(b.getAttribute("aria-label") ?? ""),
  );
  open?.click();
  await new Promise((r) => setTimeout(r, 600));
  document.querySelector('[data-cat="layout"]')?.click();
  await new Promise((r) => setTimeout(r, 600));
  return document.body.innerText;
});
check(
  "「その他」 is no longer an arrangeable button",
  !/More \(⋯\)|その他（⋯）/.test(pool),
);

await browser.close();
console.log(failures === 0 ? "\nall checks passed" : `\n${failures} check(s) failed`);
process.exit(failures === 0 ? 0 : 1);
