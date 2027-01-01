import { expect, test, type Locator, type Page } from "@playwright/test";

import { expectFile, openLocal, seed } from "./local";

async function asInstalledApp(page: Page) {
  await page.addInitScript(() => {
    const real = window.matchMedia.bind(window);
    window.matchMedia = (query: string) =>
      query.includes("display-mode: standalone") ? real("all") : real(query);
  });
}

const panes = (page: Page) => page.locator(".wsd-pane:visible");
/** The pane whose shown tab is this note. */
const pane = (page: Page, name: string) =>
  panes(page).filter({ has: page.locator("[aria-current]", { hasText: new RegExp(`^${name}$`) }) });
const active = (page: Page) => page.locator(".wsd-pane[data-active] [aria-current]");
const tab = (page: Page, name: string) => page.locator(".wsd-note-tab", { hasText: new RegExp(`^${name}$`) });
const body = (p: Locator) => p.locator("iframe").contentFrame();
/** Every pane's tabs, the panes from left to right and then down. */
const strips = (page: Page) =>
  panes(page).evaluateAll((all) =>
    all
      .map((el) => ({ r: el.getBoundingClientRect(), tabs: Array.from(el.querySelectorAll(".wsd-note-tab"), (t) => t.textContent) }))
      .sort((a, b) => a.r.left - b.r.left || a.r.top - b.r.top)
      .map((p) => p.tabs.join(" ")),
  );
/** The panes have stopped moving. */
const settled = (page: Page) =>
  expect
    .poll(() => page.evaluate(() => document.getAnimations().filter((a) => a.id === "wsd-pane").length))
    .toBe(0);
const SIDES = { left: [0.05, 0.5], right: [0.95, 0.5], top: [0.5, 0.12], bottom: [0.5, 0.95], middle: [0.5, 0.5] };

/** Drag to a place in `to`, given as shares of its box. */
async function drag(page: Page, what: Locator, to: Locator, at: keyof typeof SIDES) {
  await settled(page);
  const a = (await what.boundingBox())!;
  const b = (await to.boundingBox())!;
  const x = b.x + b.width * SIDES[at][0];
  const y = b.y + b.height * SIDES[at][1];
  await page.mouse.move(a.x + a.width / 3, a.y + a.height / 2);
  await page.mouse.down();
  await page.mouse.move(a.x + a.width / 3 + 8, a.y + a.height / 2 + 8, { steps: 3 });
  await page.waitForTimeout(50);
  await page.mouse.move(x, y, { steps: 5 });
}
async function drop(page: Page, what: Locator, to: Locator, at: keyof typeof SIDES) {
  await drag(page, what, to, at);
  await page.mouse.up();
}

const content = (page: Page) => page.locator("[data-note-panes]");

test.beforeEach(async ({ page }) => {
  await asInstalledApp(page);
  await page.setViewportSize({ width: 1500, height: 900 });
  await openLocal(page);
  await seed(page, { "A.md": "Text of A\n", "B.md": "Text of B\n", "C.md": "Text of C\n", "D.md": "Text of D\n" });
  for (const name of ["A", "B", "C"]) {
    await page.goto(`/local/note/${name}.md`);
    await expect(page.locator(".wsd-note-tab [aria-current]")).toHaveText(name);
  }
});

test("a tab dropped on a side splits the window, as often as there is room", async ({ page }) => {
  await drag(page, tab(page, "A"), content(page), "right");
  await expect(page.getByText("Split right")).toBeVisible();
  await page.mouse.up();
  await expect(panes(page)).toHaveCount(2);
  await expect(active(page)).toHaveText("A");
  await expect(body(pane(page, "A")).getByText("Text of A")).toBeVisible();
  await expect(body(pane(page, "C")).getByText("Text of C")).toBeVisible();
  await expect(page).toHaveURL(/\/A\.md$/);

  await drop(page, tab(page, "B"), pane(page, "C"), "bottom");
  await expect(panes(page)).toHaveCount(3);
  await settled(page);
  const c = (await pane(page, "C").boundingBox())!;
  const b = (await pane(page, "B").boundingBox())!;
  expect(Math.abs(c.height - b.height)).toBeLessThan(2);
  expect(b.y).toBeGreaterThan(c.y);

  // From the file tree too.
  await drop(page, page.locator("[data-sidebar-tree]").getByRole("link", { name: "D" }), pane(page, "A"), "top");
  await expect(panes(page)).toHaveCount(4);
  await expect(body(pane(page, "D")).getByText("Text of D")).toBeVisible();

  // Kept for the next time.
  await page.reload();
  await expect(panes(page)).toHaveCount(4);
  await expect(active(page)).toHaveText("D");
  await expect(body(pane(page, "B")).getByText("Text of B")).toBeVisible();
});

test("the pane last pressed is the one the tree and the keys act on", async ({ page }) => {
  await drop(page, tab(page, "A"), content(page), "right");
  await expect(active(page)).toHaveText("A");
  await body(pane(page, "C")).getByText("Text of C").click();
  await expect(active(page)).toHaveText("C");
  await expect(page).toHaveURL(/\/C\.md$/);

  // A key pressed inside the pane.
  await page.keyboard.press("Control+Alt+ArrowLeft");
  await expect(active(page)).toHaveText("B");

  const tree = page.locator("[data-sidebar-tree]");
  await tree.getByRole("link", { name: "D" }).click();
  await expect(active(page)).toHaveText("D");
  await expect(body(pane(page, "D")).getByText("Text of D")).toBeVisible();
  // One open elsewhere is shown where it is.
  await tree.getByRole("link", { name: "A" }).click();
  await expect(active(page)).toHaveText("A");
  await expect.poll(() => strips(page)).toEqual(["B D C", "A"]);

  // The last tab closes the pane.
  await page.keyboard.press("Control+w");
  await expect(panes(page)).toHaveCount(1);
  await page.reload();
  await expect(panes(page)).toHaveCount(0);
  await expect(page.locator(".wsd-note-tab")).toHaveText(["B", "D", "C"]);
});

test("tabs are put in order, and moved to another pane", async ({ page }) => {
  await drag(page, tab(page, "C"), tab(page, "A"), "left");
  await page.mouse.up();
  await expect(page.locator(".wsd-note-tab")).toHaveText(["C", "A", "B"]);

  await drop(page, tab(page, "A"), content(page), "right");
  await expect(panes(page)).toHaveCount(2);
  await drop(page, tab(page, "B"), pane(page, "A"), "middle");
  await expect(active(page)).toHaveText("B");
  await expect.poll(() => strips(page)).toEqual(["C", "A B"]);
  // The last one leaving takes its pane with it.
  await drop(page, tab(page, "C"), tab(page, "A"), "left");
  await expect(panes(page)).toHaveCount(1);
  await expect(page.locator(".wsd-note-tab:visible")).toHaveText(["C", "A", "B"]);
});

test("Escape calls a drag off", async ({ page }) => {
  await drag(page, tab(page, "A"), content(page), "right");
  await expect(page.getByText("Split right")).toBeVisible();
  await page.keyboard.press("Escape");
  await page.mouse.up();
  await expect(page.getByText("Split right")).toHaveCount(0);
  await expect(panes(page)).toHaveCount(0);
});

test("the border moves, keeps both readable, and evens out", async ({ page }) => {
  await drop(page, tab(page, "A"), content(page), "right");
  await expect(panes(page)).toHaveCount(2);
  const width = async (name: string) => (await pane(page, name).boundingBox())!.width;
  const border = page.getByRole("separator", { name: "Resize panes" });
  await settled(page);
  const b = (await border.boundingBox())!;
  const even = await width("C");
  await page.mouse.move(b.x + b.width / 2, 400);
  await page.mouse.down();
  await page.mouse.move(b.x - 150, 400, { steps: 4 });
  await expect.poll(() => width("C")).toBeLessThan(even - 140);
  await page.mouse.move(300, 400, { steps: 4 });
  await page.mouse.up();
  await expect.poll(() => width("C")).toBe(240);
  await border.dblclick();
  await expect.poll(async () => Math.abs((await width("C")) - even)).toBeLessThan(2);
});

test("what is being written is saved when its note is split off or left", async ({ page }) => {
  await page.goto("/local/note/C.md?edit=1");
  await page.locator(".cm-content").getByText("Text of C").click();
  await page.keyboard.type("before ");
  await drop(page, tab(page, "C"), page.locator(".cm-content"), "right").catch(() => {});
  if ((await panes(page).count()) === 0) await drop(page, tab(page, "C"), content(page), "right");
  await expect(panes(page)).toHaveCount(2);
  await expectFile(page, "C.md", (t) => t?.includes("before") ?? false);
  // Still being edited, in its pane, with what was typed.
  const editor = body(pane(page, "C")).locator(".cm-content");
  await expect(editor).toContainText("before");
  await editor.click();
  await page.keyboard.type("after ");
  await body(pane(page, "B")).getByText("Text of B").click();
  await expectFile(page, "C.md", (t) => t?.includes("after") ?? false);
});

test("search and renaming from inside a pane reach the window", async ({ page }) => {
  await drop(page, tab(page, "A"), content(page), "right");
  await body(pane(page, "C")).getByText("Text of C").click();
  await page.keyboard.press("Control+k");
  await page.getByPlaceholder(/^Search names/).fill("Welcome");
  await expect(page.getByText("Welcome.md", { exact: true }).last()).toBeVisible();
  await page.keyboard.press("Enter");
  await expect(active(page)).toHaveText("Welcome");
  await expect.poll(() => strips(page)).toEqual(["B C Welcome", "A"]);

  // The title, in the pane's own editor.
  const d = body(pane(page, "Welcome"));
  await d.locator("article.websidian-prose").click();
  await page.keyboard.press("e");
  const title = d.locator(".wsd-note-title").first();
  await title.fill("Renamed");
  await title.press("Enter");
  await title.press("Enter");
  await expect(active(page)).toHaveText("Renamed", { timeout: 15_000 });
  await expect(page.locator("[data-sidebar-tree]").getByRole("link", { name: "Renamed" })).toBeVisible();
  await expect(page).toHaveURL(/\/Renamed\.md$/);

  // A pane left on the home opens there again.
  await page.keyboard.press("Escape");
  await body(pane(page, "Renamed")).getByRole("button", { name: "Home" }).first().click();
  await expect(page).toHaveURL(/\/local$/);
  await body(pane(page, "A")).getByText("Text of A").click();
  await page.reload();
  await expect(body(pane(page, "A")).getByText("Text of A")).toBeVisible();
  await expect(panes(page).locator("[aria-current]")).toHaveText(["A"]);
});

test("only a workspace's own pages may be framed, and only by this site", async ({ request }) => {
  const policy = async (path: string) => (await request.get(path)).headers()["content-security-policy"];
  expect(await policy("/local/note/A.md")).toContain("frame-ancestors 'self'");
  expect(await policy("/local")).toContain("frame-ancestors 'self'");
  expect(await policy("/docs")).toContain("frame-ancestors 'none'");
  expect(await policy("/login")).toContain("frame-ancestors 'none'");
});

/** The frames kept out of sight, by the note each has drawn. */
const spares = (page: Page) =>
  page.evaluate(() =>
    Array.from(document.querySelectorAll<HTMLIFrameElement>('[data-away="spare"] iframe'), (f) => {
      const text = f.contentDocument?.querySelector("article.websidian-prose")?.textContent ?? "";
      return /Text of (\w)/.exec(text)?.[1] ?? "";
    }).sort(),
  );

test("the open tabs are ready out of sight, and a split shows them without loading", async ({ page }) => {
  await expect.poll(() => spares(page), { timeout: 30_000 }).toEqual(["A", "B", "C"]);
  // Nobody has looked at them: what was viewed last is still the page's note.
  const views = await page.evaluate(() => {
    const key = Object.keys(localStorage).find((k) => k.includes("homeViews"))!;
    return Object.entries(JSON.parse(localStorage.getItem(key)!) as Record<string, number>).sort((a, b) => b[1] - a[1])[0][0];
  });
  expect(views).toBe("C.md");
  expect(await page.evaluate(() => document.activeElement?.tagName)).not.toBe("IFRAME");

  // Marked, so that one loaded again would be told apart.
  await page.evaluate(() => {
    for (const f of document.querySelectorAll("iframe")) (f.contentWindow as Window & { kept?: boolean }).kept = true;
  });
  await drop(page, tab(page, "A"), content(page), "right");
  await expect(panes(page)).toHaveCount(2);
  await expect(body(pane(page, "A")).getByText("Text of A")).toBeVisible();
  const kept = () =>
    page.evaluate(() =>
      Array.from(
        document.querySelectorAll<HTMLIFrameElement>(".wsd-pane:not([data-away]) iframe"),
        (f) => (f.contentWindow as Window & { kept?: boolean }).kept === true,
      ),
    );
  expect(await kept()).toEqual([true, true]);

  // The note on screen split off takes its frame along; the next one was ready.
  await drop(page, tab(page, "C"), pane(page, "C"), "bottom");
  await expect(panes(page)).toHaveCount(3);
  await expect(body(pane(page, "B")).getByText("Text of B")).toBeVisible();
  expect(await kept()).toEqual([true, true, true]);
});

test("a note written since it was made ready is shown as it is now", async ({ page }) => {
  await expect.poll(() => spares(page), { timeout: 30_000 }).toEqual(["A", "B", "C"]);
  await page.goto("/local/note/C.md?edit=1");
  await expect.poll(() => spares(page), { timeout: 30_000 }).toEqual(["A", "B", "C"]);
  await page.locator(".cm-content").getByText("Text of C").click();
  await page.keyboard.type("newer ");
  await page.keyboard.press("Escape");
  await drop(page, tab(page, "A"), content(page), "right");
  await expect(panes(page)).toHaveCount(2);
  await expect(body(pane(page, "C")).getByText("newer")).toBeVisible();
  await expectFile(page, "C.md", (t) => t?.includes("newer") ?? false);
});

test("a closed tab is not kept ready", async ({ page }) => {
  await expect.poll(() => spares(page), { timeout: 30_000 }).toEqual(["A", "B", "C"]);
  await tab(page, "B").hover();
  await tab(page, "B").getByRole("button").click();
  await expect.poll(() => spares(page), { timeout: 15_000 }).toEqual(["A", "C"]);
});
