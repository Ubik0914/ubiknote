// Word motion in the real editor, pressing the real keys.
//
//   tools/perf/serve.sh
//   node tools/perf/word-motion-e2e.mjs
//
// The unit tests cover where the stops are. What they cannot cover is whether
// the chord reaches this code at all: the binding has to beat the default
// keymap, which owns ⌃←/→ (⌥←/→ on a Mac) and answers them with the group
// commands this stands in for. A wrong precedence passes every unit test and
// changes nothing on screen.
//
// Each press is read back as a selection, because the text a Shift press
// covers *is* where it stopped, and it needs no reach into the editor's
// internals to see. Headless Chromium is not a Mac, so the chord here is the
// Ctrl one.
//
// Pass: Japanese stops at each word; English is untouched, `don't` and `3.14`
// included; and a plain press moves without selecting.
import { signedInContext } from "./browser.mjs";

const APP = process.env.APP ?? "http://127.0.0.1:3100";
const NOTE = `${APP}/workspace/testuser/notes/note/Note0.md?edit=1`;

let failures = 0;
const check = (name, got, want) => {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  console.log(`${ok ? "ok  " : "FAIL"} ${name}`);
  if (!ok) {
    console.log(`       got  ${JSON.stringify(got)}`);
    console.log(`       want ${JSON.stringify(want)}`);
    failures++;
  }
};

const { browser, ctx } = await signedInContext(APP);
const page = await ctx.newPage();
await page.goto(NOTE, { waitUntil: "networkidle" });
const content = page.locator(".cm-content");
await content.waitFor({ state: "visible", timeout: 20_000 });

/** Replace the note with one line and put the caret at its start. */
async function line(text) {
  await content.click();
  await page.keyboard.press("Control+a");
  await page.keyboard.type(text);
  await page.waitForTimeout(150);
  await page.keyboard.press("Control+Home");
  await page.waitForTimeout(150);
}

/** What each of `n` presses of the chord has covered, as text. */
async function press(chord, n) {
  const out = [];
  for (let i = 0; i < n; i++) {
    await page.keyboard.press(chord);
    await page.waitForTimeout(60);
    out.push(await page.evaluate(() => window.getSelection()?.toString() ?? ""));
  }
  return out;
}

// 1. Japanese: the sentence CodeMirror reads as one word.
await line("吾輩は猫である");
check("⇧⌃→ walks a Japanese sentence by word", await press("Control+Shift+ArrowRight", 5), [
  "吾輩",
  "吾輩は",
  "吾輩は猫",
  "吾輩は猫で",
  "吾輩は猫である",
]);

// 2. Backwards, from the end.
await line("吾輩は猫である");
await page.keyboard.press("Control+End");
await page.waitForTimeout(150);
check("⇧⌃← walks it back", await press("Control+Shift+ArrowLeft", 3), [
  "ある",
  "である",
  "猫である",
]);

// 3. English is left exactly as it was. `don't` and `3.14` are the two the
//    segmenter would read as one word and CodeMirror splits; the nearer stop
//    wins, so they stay split.
await line("don't stop 3.14");
check("English keeps the stops it had", await press("Control+Shift+ArrowRight", 6), [
  "don",
  "don'",
  "don't",
  "don't stop",
  "don't stop 3",
  "don't stop 3.",
]);

// 4. A press without Shift moves and selects nothing.
await line("吾輩は猫である");
check("⌃→ moves without selecting", await press("Control+ArrowRight", 2), ["", ""]);
// …and lands where the Shift version said it would.
check("…and the caret got there", await press("Control+Shift+ArrowRight", 1), ["猫"]);

// 5. The end of a line is CodeMirror's business: every stop added here is
//    inside the line the caret is on, so crossing one has to fall through.
await line("あい\nうえ");
await page.keyboard.press("Control+Home");
await page.waitForTimeout(150);
const across = await press("Control+Shift+ArrowRight", 2);
check(
  "a line end falls through to the default motion",
  across.map((s) => s.replace(/\s+/g, "·")),
  ["あい", "あい·うえ"],
);

await browser.close();
console.log(failures === 0 ? "\nall checks passed" : `\n${failures} check(s) failed`);
process.exit(failures === 0 ? 0 : 1);
