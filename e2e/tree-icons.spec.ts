import { expect, test } from "@playwright/test";

import { openLocal, seed } from "./local";

// A note's own icon leads its row in the file tree.

test("the tree shows the icon a note sets, and the file icon otherwise", async ({ page }) => {
  await openLocal(page);
  await seed(page, {
    "Emoji.md": "---\nicon: 🚀\n---\n\nBody\n",
    "Drawn.md": '---\nicon: "svg:star"\n---\n\nBody\n',
    "Word.md": "---\nicon: LiRocket\n---\n\nBody\n",
    "Plain.md": "Body\n",
  });
  await page.goto("/local/note/Emoji.md?edit=1");

  const row = (name: string) => page.locator(`[data-swipe-path="${name}.md"]`).getByRole("link", { name });
  const icon = (name: string) => row(name).getByTestId("tree-note-icon");
  await expect(icon("Emoji")).toHaveText("🚀");
  await expect(icon("Drawn").locator("svg")).toBeVisible();
  await expect(row("Word")).toBeVisible();
  await expect(icon("Word")).toHaveCount(0);
  await expect(icon("Plain")).toHaveCount(0);

  // Names line up whatever leads them. Measured in layout, not on screen: each
  // row slides in on its own delay, so screen positions differ until it lands.
  const x = (name: string) => row(name).locator("span.truncate").evaluate((el) => (el as HTMLElement).offsetLeft);
  expect(await x("Emoji")).toBe(await x("Plain"));
  expect(await x("Drawn")).toBe(await x("Plain"));

  // Changing the icon on the page changes the row.
  await page.getByRole("button", { name: "Change icon" }).click();
  await page.getByRole("dialog", { name: "Note icon" }).getByText("📚", { exact: true }).click();
  await expect(icon("Emoji")).toHaveText("📚");
});
