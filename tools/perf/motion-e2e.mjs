// The motion system, in a real browser.
//
//   tools/perf/serve.sh
//   node tools/perf/motion-e2e.mjs
//
// Two things here cannot be unit-tested and both fail silently.
//
// The first is whether the duration tokens resolve at all. A typo in a
// variable name, a theme that redefines three of the four, a rule that lands
// outside `:root` — any of those leaves `animation-duration` empty, and an
// empty duration is not an error, it is zero. The app then looks like it did
// before any of this, and nothing anywhere says so.
//
// The second is `prefers-reduced-motion`. It used to be honoured by ten
// hand-written blocks, one per animation; it is now one rule that collapses
// the tokens. That is strictly better except in one way: if the rule stops
// applying, every animation in the app ignores the preference at once instead
// of one of them doing so. Nothing on screen looks wrong to whoever wrote the
// change, because they are not the person who asked for less movement.
//
// So this reads computed styles with the preference off and on, through
// Playwright's own emulation, which is the same signal the media query reads.
//
// Pass: every token resolves, controls transition, the pill animates, and
// asking for less movement collapses all of it without breaking the end state.
import { chromium } from "./browser.mjs";

const APP = process.env.APP ?? "http://127.0.0.1:3100";

let failures = 0;
const check = (name, ok, detail) => {
  console.log(`${ok ? "ok  " : "FAIL"} ${name}`);
  if (!ok) {
    if (detail !== undefined) console.log(`       ${detail}`);
    failures++;
  }
};

// `chromium()` hands back the launcher, not a browser (browser.mjs).
const browser = await (await chromium()).launch();

/** Read the motion tokens and a few computed styles, at a given preference. */
async function sample(reducedMotion) {
  const ctx = await browser.newContext({ reducedMotion });
  const page = await ctx.newPage();
  // The docs site carries globals.css and needs no session, so the tokens can
  // be read without standing a signed-in workspace up first.
  await page.goto(`${APP}/docs`, { waitUntil: "networkidle" });
  const out = await page.evaluate(() => {
    const root = getComputedStyle(document.documentElement);
    const tokens = {};
    for (const n of ["1", "2", "3", "4"]) {
      tokens[`dur-${n}`] = root.getPropertyValue(`--wsd-dur-${n}`).trim();
    }
    for (const n of ["out", "in", "io"]) {
      tokens[`ease-${n}`] = root.getPropertyValue(`--wsd-ease-${n}`).trim();
    }

    // A real control on the page, to see the rule land rather than the token.
    const probe = document.createElement("button");
    probe.textContent = "probe";
    document.body.appendChild(probe);
    const btn = getComputedStyle(probe);
    const control = {
      duration: btn.transitionDuration,
      property: btn.transitionProperty,
    };
    probe.remove();

    // A link, to see that the transform transition is scoped to things that
    // are a target. A blanket transform transition turns every drag in the
    // app into a rubber band, so this is worth a check of its own.
    const anchor = document.createElement("a");
    anchor.href = "#";
    document.body.appendChild(anchor);
    const link = { property: getComputedStyle(anchor).transitionProperty };
    anchor.remove();

    // The pill's entrance, asked of the class rather than of a live pill:
    // whether one is on screen depends on a save or a remote write, and the
    // question here is only whether the animation is wired to the tokens.
    const pill = document.createElement("div");
    pill.className = "wsd-toast-in";
    document.body.appendChild(pill);
    const pillStyle = getComputedStyle(pill);
    const entrance = {
      name: pillStyle.animationName,
      duration: pillStyle.animationDuration,
    };
    pill.remove();

    return { tokens, control, link, entrance };
  });
  await ctx.close();
  return out;
}

const normal = await sample("no-preference");
const reduced = await sample("reduce");

// ── Every token resolves ─────────────────────────────────────────────────────
for (const [name, value] of Object.entries(normal.tokens)) {
  check(
    `--wsd-${name} resolves`,
    value.length > 0,
    "empty, so anything reading it animates in zero time and looks disabled",
  );
}

const ms = (v) => (v.endsWith("ms") ? parseFloat(v) : parseFloat(v) * 1000);

check(
  "the durations are a scale, in order",
  ms(normal.tokens["dur-1"]) < ms(normal.tokens["dur-2"]) &&
    ms(normal.tokens["dur-2"]) < ms(normal.tokens["dur-3"]) &&
    ms(normal.tokens["dur-3"]) < ms(normal.tokens["dur-4"]),
  JSON.stringify(normal.tokens),
);
check(
  "and inside the range this repo settled on (120–320ms)",
  ms(normal.tokens["dur-1"]) >= 100 && ms(normal.tokens["dur-4"]) <= 400,
  `dur-1 ${normal.tokens["dur-1"]}, dur-4 ${normal.tokens["dur-4"]}`,
);

// ── A plain control answers the pointer ──────────────────────────────────────
check(
  "an ordinary button transitions without being given a class",
  ms(normal.control.duration.split(",")[0]) > 0,
  `transition-duration ${normal.control.duration}`,
);
check(
  "including its transform, so a press can be felt",
  normal.control.property.includes("transform"),
  `transition-property ${normal.control.property}`,
);
check(
  "but a link does not, so dragging is not rubber-banded",
  !normal.link.property.includes("transform"),
  `a link's transition-property is ${normal.link.property}`,
);

// ── The pill's entrance is wired to the tokens ───────────────────────────────
check(
  "the pill entrance is a real animation",
  normal.entrance.name === "wsdToastIn",
  `animation-name ${normal.entrance.name}`,
);
check(
  "and takes its duration from a token",
  ms(normal.entrance.duration) === ms(normal.tokens["dur-3"]),
  `${normal.entrance.duration} vs token ${normal.tokens["dur-3"]}`,
);

// ── Asking for less movement reaches all of it ───────────────────────────────
for (const n of ["1", "2", "3", "4"]) {
  check(
    `reduced motion collapses --wsd-dur-${n}`,
    ms(reduced.tokens[`dur-${n}`]) <= 1,
    `still ${reduced.tokens[`dur-${n}`]} — the preference is not reaching the tokens`,
  );
}
check(
  "reduced motion reaches a control that was never named",
  ms(reduced.control.duration.split(",")[0]) <= 1,
  `transition-duration ${reduced.control.duration}`,
);
check(
  "and the pill's entrance with it",
  ms(reduced.entrance.duration) <= 1,
  `animation-duration ${reduced.entrance.duration}`,
);
check(
  "without switching the animation off outright",
  // `animation: none` would drop the fill mode too, and the end state is what
  // the entrance exists to arrive at. One frame keeps it.
  reduced.entrance.name === "wsdToastIn",
  `animation-name ${reduced.entrance.name}`,
);
check(
  "and the easing curves survive, so nothing is left undefined",
  reduced.tokens["ease-out"].length > 0,
  "ease-out is empty under reduced motion",
);

// ── The press is actually felt ───────────────────────────────────────────────
// Read off a real button being held down, because the rule that scales it is
// a `:where()` selector at zero specificity — anything in the app that sets
// its own transform silently wins, and the transition property check above
// would still pass.
{
  const ctx = await browser.newContext();
  const page = await ctx.newPage();
  await page.goto(`${APP}/docs`, { waitUntil: "networkidle" });
  // The first button in the DOM may be an off-screen skip link or a closed
  // menu's trigger, which has no box to press.
  const button = page.locator("button:visible").first();
  await button.waitFor({ state: "visible", timeout: 15_000 });
  const at = await button.boundingBox();
  const before = await button.evaluate((el) => getComputedStyle(el).transform);
  await page.mouse.move(at.x + at.width / 2, at.y + at.height / 2);
  await page.mouse.down();
  await page.waitForTimeout(200);
  const during = await button.evaluate((el) => getComputedStyle(el).transform);
  await page.mouse.up();
  await page.waitForTimeout(200);
  const after = await button.evaluate((el) => getComputedStyle(el).transform);
  await ctx.close();

  // `matrix(a, …)` — `a` is the horizontal scale. "none" reads as 1.
  const scaleOf = (v) =>
    v === "none" ? 1 : parseFloat(v.replace(/^matrix\(/, "").split(",")[0]);

  check(
    "a button held down gives under the pointer",
    scaleOf(during) < 1,
    `transform while pressed is ${during}`,
  );
  check(
    "and comes back when released",
    scaleOf(after) === 1 && scaleOf(before) === 1,
    `before ${before}, after ${after}`,
  );
  check(
    "by a margin small enough not to lurch",
    scaleOf(during) >= 0.93,
    `scaled to ${scaleOf(during)}`,
  );
}

await browser.close();
console.log(failures === 0 ? "\nall checks passed" : `\n${failures} check(s) failed`);
process.exit(failures === 0 ? 0 : 1);
