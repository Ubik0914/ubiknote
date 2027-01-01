import { expect, test, type Page } from "@playwright/test";

import { expectFile, openLocal, seed } from "./local";

const crumbs = (page: Page) => page.getByRole("navigation", { name: "Folders of this note" });

test.beforeEach(async ({ page }) => {
  await openLocal(page);
  await seed(page, {
    "Top.md": "# Top\n",
    "work/minutes/2027/Weekly.md": "# Weekly\n\nHello\n",
    "work/minutes/2026/Old.md": "# Old\n",
    "work/minutes/How to write.md": "# How\n",
  });
});

test("a folder above the title lists what is in it, and opens a note from there", async ({ page }) => {
  await page.goto("/local/note/work/minutes/2027/Weekly.md");
  await expect(crumbs(page).getByRole("button")).toHaveText(["work", "minutes", "2027"]);

  await crumbs(page).getByRole("button", { name: "minutes", exact: true }).click();
  await expect(crumbs(page).getByRole("link")).toHaveText(["How to write"]);
  // Into a folder of it and back out again.
  await crumbs(page).getByRole("button", { name: "2026", exact: true }).click();
  await expect(crumbs(page).getByRole("link")).toHaveText(["Old"]);
  await crumbs(page).getByRole("button", { name: "Back to the folder above" }).click();
  await crumbs(page).getByRole("link", { name: "How to write" }).click();
  await expect(page).toHaveURL(/How%20to%20write\.md$/);
  await expect(crumbs(page).getByRole("button")).toHaveText(["work", "minutes"]);
});

test("the keyboard opens it, moves in it and closes it", async ({ page }) => {
  await page.goto("/local/note/work/minutes/2027/Weekly.md");
  const minutes = crumbs(page).getByRole("button", { name: "minutes", exact: true });
  await minutes.press("Enter");
  // It starts on the folder the note is in.
  await expect(crumbs(page).locator("[data-active]")).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(crumbs(page).getByRole("link")).toHaveCount(0);
  await expect(minutes).toBeFocused();
});

test("a note at the top has none, and the title stays where it is", async ({ page }) => {
  await page.goto("/local/note/Top.md");
  const title = page.locator(".wsd-note-title").first();
  await expect(title).toBeVisible();
  const y = (await title.boundingBox())!.y;
  await expect(crumbs(page)).toHaveCount(0);
  await page.goto("/local/note/work/minutes/2027/Weekly.md");
  await expect(crumbs(page)).toBeVisible();
  expect((await title.boundingBox())!.y).toBe(y);
});

test("a phone keeps the nearest two and folds the rest", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 800 });
  await page.goto("/local/note/work/minutes/2027/Weekly.md");
  await expect(crumbs(page).getByRole("button")).toHaveText(["…", "minutes", "2027"]);
  await crumbs(page).getByRole("button", { name: "Folders not shown" }).click();
  await crumbs(page).getByRole("button", { name: "work", exact: true }).click();
  await expect(crumbs(page).locator("[data-active]")).toContainText("minutes");
});

test("leaving through it while editing saves the note", async ({ page }) => {
  await page.goto("/local/note/work/minutes/2027/Weekly.md?edit=1");
  await page.locator(".cm-content").getByText("Hello").click();
  await page.keyboard.type("typed just now ");
  await crumbs(page).getByRole("button", { name: "minutes", exact: true }).click();
  await crumbs(page).getByRole("link", { name: "How to write" }).click();
  await expect(page).toHaveURL(/How%20to%20write\.md$/);
  await expectFile(page, "work/minutes/2027/Weekly.md", (text) => text?.includes("typed just now") ?? false);
});
