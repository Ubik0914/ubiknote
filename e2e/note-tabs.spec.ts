import { expect, test, type Page } from "@playwright/test";

import { expectFile, openLocal, seed } from "./local";

// The tabs are the installed app's. A test browser cannot be one, so the one
// question asked of it — display-mode — is answered here.
async function asInstalledApp(page: Page) {
  await page.addInitScript(() => {
    const real = window.matchMedia.bind(window);
    window.matchMedia = (query: string) =>
      query.includes("display-mode: standalone") ? real("all") : real(query);
  });
}

const long = (name: string) =>
  `# ${name}\n\n${Array.from({ length: 120 }, (_, i) => `${name} line ${i}`).join("\n\n")}\n`;

const tabs = (page: Page) => page.getByRole("navigation", { name: "Open notes" });
const names = (page: Page) => tabs(page).locator("a[data-tab]").allTextContents();
const scroller = (page: Page) => page.locator(".overflow-y-auto", { hasText: "line 119" }).last();

async function open(page: Page, name: string) {
  await page.goto(`/local/note/${name}.md`);
  await expect(tabs(page).locator("[aria-current]")).toHaveText(name);
}

test("a browser window has no tabs", async ({ page }) => {
  await openLocal(page);
  await seed(page, { "A.md": long("A") });
  await page.goto("/local/note/A.md");
  await expect(page.getByText("A line 3", { exact: true })).toBeVisible();
  await expect(tabs(page)).toHaveCount(0);
});

test.describe("installed", () => {
  test.beforeEach(async ({ page }) => {
    await asInstalledApp(page);
    await openLocal(page);
    await seed(page, { "A.md": long("A"), "B.md": long("B"), "C.md": long("C") });
    await open(page, "A");
    await open(page, "B");
    await open(page, "C");
  });

  test("notes open as tabs, are kept, and close to the one beside them", async ({ page }) => {
    expect(await names(page)).toEqual(["A", "B", "C"]);
    await page.reload();
    await expect.poll(() => names(page)).toEqual(["A", "B", "C"]);

    await tabs(page).getByRole("link", { name: "B" }).click();
    await expect(page).toHaveURL(/\/B\.md$/);
    await page.getByRole("button", { name: "Close the tab “B”" }).click();
    await expect(page).toHaveURL(/\/C\.md$/);
    await expect.poll(() => names(page)).toEqual(["A", "C"]);

    await tabs(page).getByRole("link", { name: "A" }).click({ button: "middle" });
    await expect.poll(() => names(page)).toEqual(["C"]);
    await expect(page).toHaveURL(/\/C\.md$/);

    await page.getByRole("button", { name: "Close the tab “C”" }).click();
    await expect(page).toHaveURL(/\/local$/);
    await expect(tabs(page)).toHaveCount(0);
  });

  test("a tab opens where it was left", async ({ page }) => {
    await expect(page.getByText("C line 3", { exact: true })).toBeVisible();
    await scroller(page).evaluate((el) => (el.scrollTop = 1500));
    await tabs(page).getByRole("link", { name: "A" }).click();
    await expect(page.getByText("A line 3", { exact: true })).toBeInViewport();
    await tabs(page).getByRole("link", { name: "C" }).click();
    await expect(page.getByText("C line 3", { exact: true })).toBeAttached();
    await expect.poll(() => scroller(page).evaluate((el) => Math.round(el.scrollTop / 50))).toBe(30);
  });

  test("a renamed note keeps its tab, under the new name", async ({ page }) => {
    await page.goto("/local/note/B.md?edit=1");
    const title = page.locator("input.wsd-note-title");
    await title.fill("Renamed");
    await title.press("Enter");
    await title.press("Enter");
    await expect(page).toHaveURL(/\/Renamed\.md/);
    await expect.poll(() => names(page)).toEqual(["A", "Renamed", "C"]);
  });

  test("the keyboard moves between tabs and closes them", async ({ page }) => {
    await page.keyboard.press("Control+Alt+ArrowLeft");
    await expect(page).toHaveURL(/\/B\.md$/);
    await page.keyboard.press("Control+Alt+ArrowRight");
    await expect(page).toHaveURL(/\/C\.md$/);
    await page.keyboard.press("Control+Alt+ArrowRight");
    await expect(page).toHaveURL(/\/A\.md$/);
    await page.keyboard.press("Control+w");
    await expect(page).toHaveURL(/\/B\.md$/);
    await expect.poll(() => names(page)).toEqual(["B", "C"]);

    // ⌘⇧T brings them back where they were, the last closed first — from the
    // home too, once every tab is closed.
    await page.keyboard.press("Control+w");
    await expect.poll(() => names(page)).toEqual(["C"]);
    await page.keyboard.press("Control+w");
    await expect(tabs(page)).toHaveCount(0);
    await page.keyboard.press("Control+Shift+t");
    await expect(page).toHaveURL(/\/C\.md$/);
    await page.keyboard.press("Control+Shift+t");
    await expect(page).toHaveURL(/\/B\.md$/);
    await page.keyboard.press("Control+Shift+t");
    await expect(page).toHaveURL(/\/A\.md$/);
    await expect.poll(() => names(page)).toEqual(["A", "B", "C"]);

    // ⌘T asks which note, and opens it beside this one.
    await page.keyboard.press("Control+t");
    const search = page.getByPlaceholder(/^Search names/);
    await search.fill("Welcome");
    await expect(page.getByText("Welcome.md", { exact: true }).last()).toBeVisible();
    await search.press("Enter");
    await expect.poll(() => names(page)).toEqual(["A", "Welcome", "B", "C"]);
  });

  test("closing the note being edited saves it", async ({ page }) => {
    await page.keyboard.press("Escape");
    await page.goto("/local/note/C.md?edit=1");
    const editor = page.locator(".cm-content");
    await editor.click();
    await page.keyboard.type("typed just now ");
    await page.getByRole("button", { name: "Close the tab “C”" }).click();
    await expect(page).toHaveURL(/\/B\.md$/);
    await expectFile(page, "C.md", (text) => text?.includes("typed just now") ?? false);
    await expect.poll(() => names(page)).toEqual(["A", "B"]);
  });
});
