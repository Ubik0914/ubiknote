import { expect, test } from "@playwright/test";

import { expectFile, openLocal, seed } from "./local";

// The editor, through the main ways a note is changed: the slash menu, a
// table, moving a block, and ticking a task while reading.

test.beforeEach(async ({ page }) => {
  await openLocal(page);
});

/** Take the slash menu's highlighted choice, once it is up. */
async function pickFirst(page: import("@playwright/test").Page) {
  const option = page.locator(".cm-tooltip-autocomplete [aria-selected=true]");
  await expect(option).toBeVisible();
  await page.waitForTimeout(150);
  await page.keyboard.press("Enter");
  await expect(page.locator(".cm-tooltip-autocomplete")).toHaveCount(0);
}

async function edit(page: import("@playwright/test").Page, path: string) {
  await page.goto(`/local/note/${encodeURIComponent(path)}?edit=1`);
  await expect(page.locator(".cm-content")).toBeVisible();
}

test("the slash menu turns a line into a heading and inserts a table", async ({ page }) => {
  await seed(page, { "Slash.md": "# Slash\n\nHello world\n" });
  await edit(page, "Slash.md");
  await page.locator(".cm-content").getByText("Hello world").click();
  await page.keyboard.press("End");
  await page.keyboard.type(" /h2");
  await pickFirst(page);
  await expect(page.locator(".cm-line").filter({ hasText: "Hello world" })).toHaveText(/## Hello world|Hello world/);

  await page.keyboard.press("Control+End");
  await page.keyboard.press("Enter");
  await page.keyboard.type("/table");
  await pickFirst(page);
  await page.keyboard.press("Control+s");
  await expectFile(page, "Slash.md", (t) => !!t && t.includes("## Hello world") && /\|\s*-{3,}\s*\|/.test(t));
});

test("``` on an empty line opens a code block with the caret inside", async ({ page }) => {
  await seed(page, { "Fence.md": "# Fence\n\nIntro\n" });
  await edit(page, "Fence.md");
  await page.locator(".cm-content").getByText("Intro").click();
  await page.keyboard.press("End");
  await page.keyboard.press("Enter");
  await page.keyboard.type("```");
  await page.keyboard.type("const a = 1;");
  await page.keyboard.press("Control+s");
  await expectFile(page, "Fence.md", (t) => t === "# Fence\n\nIntro\n```\nconst a = 1;\n```\n");
});

test("Alt+Shift+↑ moves a block above the one before it", async ({ page }) => {
  await seed(page, { "Move.md": "# Move\n\nFirst paragraph\n\nSecond paragraph\n" });
  await edit(page, "Move.md");
  await page.locator(".cm-content").getByText("Second paragraph").click();
  await page.keyboard.press("Alt+Shift+ArrowUp");
  await page.keyboard.press("Control+s");
  await expectFile(page, "Move.md", (t) => !!t && t.indexOf("Second paragraph") < t.indexOf("First paragraph"));
});

test("a task ticked while reading is written (at once, in the local workspace)", async ({ page }) => {
  await seed(page, { "Tasks.md": "# Tasks\n\n- [ ] one\n- [ ] two\n" });
  await page.goto("/local/note/Tasks.md");
  const box = page.locator("article.websidian-prose input[type=checkbox]").nth(1);
  await box.check();
  await expect(box).toBeChecked();
  await expectFile(page, "Tasks.md", (t) => t === "# Tasks\n\n- [ ] one\n- [x] two\n");
});
