import { expect, test, type Page } from "@playwright/test";

import { openLocal, seed, selectText } from "./local";

// Right-click in a note's text: the app's own menu, while reading and editing.

const note = (origin: string) =>
  `Alpha beta gamma

See [[Other]] and [site](https://example.com/x)

![dot](${origin}/icon-192.png)
`;

const menu = (page: Page) => page.getByRole("menu", { name: "Actions for this text" });
const item = (page: Page, name: string) => menu(page).getByRole("menuitem", { name, exact: true });
const names = (page: Page) => menu(page).getByRole("menuitem").allInnerTexts();
const clipboard = (page: Page) => page.evaluate(() => navigator.clipboard.readText());
const editorText = (page: Page) => page.locator(".cm-content").innerText();

async function open(page: Page, edit: boolean) {
  await seed(page, { "Menu.md": note(new URL(page.url()).origin), "Other.md": "Other note\n" });
  await page.goto(`/local/note/Menu.md${edit ? "?edit=1" : ""}`);
  await expect(page.locator(edit ? ".cm-content" : "article.websidian-prose")).toBeVisible();
}

test.beforeEach(async ({ page, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await openLocal(page);
});

test("reading: the menu offers what was clicked, and copies the selection", async ({ page }) => {
  await open(page, false);
  const prose = page.locator("article.websidian-prose");
  await prose.getByText("Alpha beta gamma").click({ button: "right" });
  expect(await names(page)).toContain("Edit this note");
  expect(await names(page)).not.toContain("Paste");
  await page.keyboard.press("Escape");
  await expect(menu(page)).toHaveCount(0);

  await selectText(page, "beta");
  // Dispatched, so the browser's own right-click does not move the selection.
  await prose.getByText("Alpha beta gamma").dispatchEvent("contextmenu", { button: 2 });
  await item(page, "Copy").click();
  await expect.poll(() => clipboard(page)).toBe("beta");

  await prose.getByRole("link", { name: "site" }).click({ button: "right" });
  await item(page, "Copy link").click();
  await expect.poll(() => clipboard(page)).toBe("https://example.com/x");

  await expect.poll(() => prose.locator("img").evaluate((el) => (el as HTMLImageElement).naturalWidth)).toBeGreaterThan(0);
  await prose.locator("img").click({ button: "right" });
  expect(await names(page)).toContain("Open image in a new tab");
  await item(page, "Copy image").click();
  await expect(page.getByText("Image copied")).toBeVisible();

  await prose.getByRole("link", { name: "Other" }).click({ button: "right" });
  await item(page, "Open link").click();
  await expect(page).toHaveURL(/Other/);
});

test("editing: cut, paste, format and select all", async ({ page }) => {
  await open(page, true);
  const line = page.locator(".cm-line").filter({ hasText: "Alpha beta gamma" });
  await line.dblclick({ position: { x: 5, y: 8 } });
  await line.click({ button: "right", position: { x: 5, y: 8 } });
  await item(page, "Text style").click();
  await item(page, "Bold").click();
  await expect.poll(() => editorText(page)).toContain("**Alpha** beta");

  await page.keyboard.press("Control+z");
  await line.dblclick({ position: { x: 5, y: 8 } });
  await line.click({ button: "right", position: { x: 5, y: 8 } });
  await item(page, "Cut").click();
  await expect.poll(() => editorText(page)).not.toContain("Alpha");
  expect((await clipboard(page)).trim()).toBe("Alpha");

  await page.keyboard.press("Control+Home");
  await page.locator(".cm-line").first().click({ button: "right", position: { x: 1, y: 8 } });
  expect(await names(page)).not.toContain("Cut");
  await item(page, "Paste").click();
  await expect.poll(() => editorText(page)).toContain("Alpha");

  await page.locator(".cm-line").first().click({ button: "right" });
  await item(page, "Paragraph type").click();
  await item(page, "Heading 2").click();
  await expect.poll(() => editorText(page)).toContain("## ");

  await page.locator(".cm-line").first().click({ button: "right" });
  await item(page, "Select all").click();
  await page.keyboard.type("x");
  await expect.poll(() => editorText(page).then((t) => t.trim())).toBe("x");
});

test("editing: a refused clipboard says so and changes nothing", async ({ page, context }) => {
  await open(page, true);
  await context.clearPermissions();
  await page.evaluate(() => {
    navigator.clipboard.read = () => Promise.reject(new DOMException("no", "NotAllowedError"));
  });
  const before = await editorText(page);
  await page.locator(".cm-line").first().click({ button: "right" });
  await item(page, "Paste").click();
  await expect(page.getByText(/did not allow reading the clipboard/)).toBeVisible();
  expect(await editorText(page)).toBe(before);
});

test("Shift+right-click, the title and touch are left to the browser", async ({ page }) => {
  await open(page, true);
  const prevented = (selector: string, init: object) =>
    page.locator(selector).first().evaluate((el, init) => {
      const e = new PointerEvent("contextmenu", { bubbles: true, cancelable: true, button: 2, ...init });
      el.dispatchEvent(e);
      return e.defaultPrevented;
    }, init);
  expect(await prevented(".cm-line", { shiftKey: true, pointerType: "mouse" })).toBe(false);
  expect(await prevented(".cm-line", { pointerType: "touch" })).toBe(false);
  expect(await prevented(".wsd-note-frame input", { pointerType: "mouse" })).toBe(false);
  await expect(menu(page)).toHaveCount(0);
  expect(await prevented(".cm-line", { pointerType: "mouse" })).toBe(true);
  await expect(menu(page)).toBeVisible();
});
