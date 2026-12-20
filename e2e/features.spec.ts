import { expect, test } from "@playwright/test";

import { expectFile, openLocal, readFile, seed, selectText } from "./local";

// Features that write files of their own: comments, canvases and database
// views. Each is checked by what it leaves in the workspace.

test.beforeEach(async ({ page }) => {
  await openLocal(page);
});

test("a comment on a passage is kept beside the note, not in it", async ({ page }) => {
  const note = "# Doc\n\nThe cat sat on the mat. The cat ran away.\n";
  await seed(page, { "Doc.md": note });
  await page.goto("/local/note/Doc.md");
  await expect(page.locator("article.websidian-prose")).toContainText("cat ran");
  await selectText(page, "cat ran");
  await page.getByTestId("comment-pick").click();
  await page.getByRole("textbox", { name: "New comment" }).fill("Which cat?");
  await page.keyboard.press("Control+Enter");
  const saved = await expectFile(page, ".workspace-md/comments/Doc.md.json", (t) => !!t && t.includes("Which cat?"));
  expect(JSON.parse(saved!).threads[0].anchor.quote).toBe("cat ran");
  expect(await readFile(page, "Doc.md")).toBe(note);
  await expect(page.getByTestId("comment-threads").first()).toContainText("Which cat?");
});

test("the comment popups move with their line in the same frame as the scroll", async ({ page }) => {
  const filler = Array.from({ length: 80 }, (_, i) => `Line ${i} of filler text.`).join("\n\n");
  await seed(page, { "Long.md": `# Long\n\nThe passage to comment on.\n\n${filler}\n` });
  await page.goto("/local/note/Long.md");
  await expect(page.locator("article.websidian-prose")).toContainText("passage to comment");
  // Scrolls the read view's own scroll box (the nearest ancestor of the note
  // that scrolls) and measures the popup before and after in one task, with
  // no frame in between: a popup that script moves after the scroll event
  // has not moved yet; one that scrolls with the text has.
  const shiftOnScroll = (selector: string, dy: number) =>
    page.evaluate(
      ([sel, d]) => {
        let el = document.querySelector("article.websidian-prose")?.parentElement ?? null;
        while (el && !(el.scrollHeight > el.clientHeight && /(auto|scroll)/.test(getComputedStyle(el).overflowY))) {
          el = el.parentElement;
        }
        const popup = document.querySelector(sel)!;
        const before = popup.getBoundingClientRect().top;
        (el ?? document.scrollingElement)!.scrollBy({ top: d, behavior: "instant" });
        return popup.getBoundingClientRect().top - before;
      },
      [selector, dy] as const,
    );

  await selectText(page, "passage to comment");
  await expect(page.getByTestId("comment-pick")).toBeVisible();
  expect(await shiftOnScroll('[data-testid="comment-pick"]', 40)).toBeCloseTo(-40, 0);

  await page.getByTestId("comment-pick").click();
  await expect(page.getByRole("dialog", { name: "New comment" })).toBeVisible();
  // Down again rather than back up: focusing the box can scroll the view to
  // its top, and from there there is no room to scroll up into.
  expect(await shiftOnScroll('[role="dialog"][aria-label="New comment"]', 40)).toBeCloseTo(-40, 0);
});

test("pressing the title opens the note's properties, and a value changed there is saved", async ({ page }) => {
  await seed(page, { "Props.md": "---\nstatus: draft\n---\n\nBody text.\n" });
  await page.goto("/local/note/Props.md");
  await expect(page.locator("article.websidian-prose")).toContainText("Body text");
  const status = page.getByRole("textbox", { name: "status" });
  await expect(status).toBeHidden();
  await page.getByRole("button", { name: "Props", exact: true }).click();
  await expect(status).toBeVisible();
  await status.fill("done");
  await status.press("Enter");
  await expectFile(page, "Props.md", (t) => t === "---\nstatus: done\n---\n\nBody text.\n");
  await page.getByRole("button", { name: "Props", exact: true }).click();
  await expect(status).toBeHidden();
});

test("a key added under Settings → Properties is offered in a note's properties", async ({ page }) => {
  await seed(page, { "Keys.md": "Body text.\n" });
  await page.goto("/local/note/Keys.md");
  await expect(page.locator("article.websidian-prose")).toContainText("Body text");

  await page.keyboard.press("Control+,");
  await page.getByRole("button", { name: /^(Properties|プロパティ)$/ }).first().click();
  const list = page.getByTestId("property-keys");
  await page.getByRole("button", { name: "Add key" }).click();
  await list.getByRole("textbox", { name: "Key" }).last().fill("priority");
  await list.getByRole("combobox", { name: "Kind" }).last().selectOption("choice");
  const choices = page.getByRole("textbox", { name: "Choices for priority" });
  await choices.fill("high, low");
  await choices.press("Enter");
  await page.getByRole("dialog", { name: "Settings" }).getByRole("button", { name: /^Save/ }).click();
  await expectFile(page, ".workspace-md/settings.json", (t) => !!t && t.includes('"priority"') && t.includes('"high"'));
  await page.keyboard.press("Escape");

  await page.getByRole("button", { name: "Keys", exact: true }).click();
  await page.getByRole("button", { name: "Add property" }).click();
  await page.getByRole("combobox", { name: "Name" }).selectOption("priority");
  await page.getByRole("combobox", { name: "Value" }).selectOption("low");
  await expectFile(page, "Keys.md", (t) => t === "---\npriority: low\n---\n\nBody text.\n");
});

test("the tags box suggests the workspace's tags", async ({ page }) => {
  await seed(page, {
    "Tagged.md": "---\ntags: [workshop, idea]\n---\n\nOne.\n",
    "Plain.md": "Two.\n",
  });
  await page.goto("/local/note/Plain.md");
  await expect(page.locator("article.websidian-prose")).toContainText("Two.");
  await page.getByRole("button", { name: "Plain", exact: true }).click();
  await page.getByRole("button", { name: "Add property" }).click();
  await page.getByRole("combobox", { name: "Name" }).selectOption("tags");
  const box = page.getByRole("combobox", { name: "Add" });
  await box.fill("wor");
  await expect(page.getByRole("option", { name: "#workshop" })).toBeVisible();
  await box.press("ArrowDown");
  await box.press("Enter");
  await page.getByRole("button", { name: "Add property" }).click();
  await expectFile(page, "Plain.md", (t) => t === "---\ntags:\n  - workshop\n---\n\nTwo.\n");
});

test("the open icon picker is drawn over the editor's toolbar, and does not scroll sideways", async ({ page }) => {
  await seed(page, { "Iconless.md": "Body text.\n" });
  await page.goto("/local/note/Iconless.md");
  await expect(page.locator("article.websidian-prose")).toContainText("Body text");
  await page.keyboard.press("e");
  const toolbar = page.locator(".wsd-md-toolbar");
  await expect(toolbar).toBeVisible();
  await page.getByRole("textbox", { name: "Note title" }).focus();
  await page.getByRole("button", { name: "Add icon" }).click();
  const picker = page.getByRole("dialog", { name: "Note icon" });
  await expect(picker).toBeVisible();
  const p = (await picker.boundingBox())!;
  const b = (await toolbar.boundingBox())!;
  // The picker reaches down over the toolbar; where they overlap, the picker
  // is what is on top.
  const top = Math.max(p.y, b.y);
  const bottom = Math.min(p.y + p.height, b.y + b.height);
  expect(bottom).toBeGreaterThan(top);
  const onTop = await page.evaluate(
    ([x, y]) => !!document.elementFromPoint(x, y)?.closest('[role="dialog"][aria-label="Note icon"]'),
    [p.x + Math.min(p.width, b.width) / 2, (top + bottom) / 2] as const,
  );
  expect(onTop).toBe(true);
  const sideways = await picker.evaluate((el) => {
    const grid = el.firstElementChild as HTMLElement;
    return grid.scrollWidth - grid.clientWidth;
  });
  expect(sideways).toBeLessThanOrEqual(0);
});

test("a font is picked from a list drawn in each font, and a web font is fetched only once chosen", async ({ page }) => {
  await seed(page, { "Fonts.md": "Body text.\n" });
  await page.goto("/local/note/Fonts.md");
  await expect(page.locator("article.websidian-prose")).toContainText("Body text");
  expect(await page.locator("#wsd-webfonts").count()).toBe(0);

  await page.keyboard.press("Control+,");
  await page.getByRole("button", { name: /^(Aa\s*)?(Text|文字)$/ }).first().click();
  await page.getByRole("button", { name: "Note font" }).click();
  const list = page.getByRole("listbox", { name: "Note font" });
  await expect(list.getByRole("group", { name: "Japanese web fonts" })).toBeVisible();
  // Browsing previews in the row's box, and changes nothing yet.
  await list.getByRole("option", { name: /Noto Serif JP/ }).hover();
  await expect(page.locator(".wsd-font-preview")).toHaveClass(/wsd-font-noto-serif-jp/);
  await expect(page.locator("html")).not.toHaveClass(/wsd-font-noto-serif-jp/);
  await list.getByRole("option", { name: /Noto Serif JP/ }).click();
  await expect(page.locator("html")).toHaveClass(/wsd-font-noto-serif-jp/);
  await expect(page.locator("#wsd-webfonts")).toHaveAttribute("href", /family=Noto\+Serif\+JP/);

  await page.getByRole("dialog", { name: "Settings" }).getByRole("button", { name: /^Save/ }).click();
  await expectFile(page, ".workspace-md/settings.json", (t) => !!t && t.includes('"noto-serif-jp"'));
  // The first paint fetches it again from the stored choice.
  await page.reload();
  await expect(page.locator("#wsd-webfonts")).toHaveAttribute("href", /family=Noto\+Serif\+JP/);
  await expect(page.locator("html")).toHaveClass(/wsd-font-noto-serif-jp/);
});

test("a font file added in Settings → Text is offered and applied", async ({ page }) => {
  const { readFileSync } = await import("node:fs");
  const ttf = readFileSync("node_modules/katex/dist/fonts/KaTeX_Main-Italic.ttf");
  await seed(page, { "Fonts.md": "Body text.\n" });
  await page.goto("/local/note/Fonts.md");
  await expect(page.locator("article.websidian-prose")).toContainText("Body text");
  await page.keyboard.press("Control+,");
  await page.getByRole("button", { name: /^(Aa\s*)?(Text|文字)$/ }).first().click();

  // Not a font, whatever its name says: turned away before it is sent.
  const input = page.locator('input[type="file"][aria-label="Add a font file"]');
  await input.setInputFiles({ name: "fake.ttf", mimeType: "font/ttf", buffer: Buffer.from("%PDF-1.4 not a font") });
  await expect(page.getByRole("dialog", { name: "Settings" }).getByRole("alert")).toContainText("not a font");

  await input.setInputFiles({ name: "KaTeX Main Italic.ttf", mimeType: "font/ttf", buffer: ttf });
  await page.getByRole("button", { name: "Note font" }).click();
  const list = page.getByRole("listbox", { name: "Note font" });
  const option = list.getByRole("group", { name: "This workspace's fonts" }).getByRole("option", { name: /KaTeX-Main-Italic/ });
  await expect(option).toBeVisible();
  await option.click();
  await expect(page.locator("html")).toHaveClass(/wsd-font-file:KaTeX-Main-Italic\.ttf/);
  // The browser has the face, from the bytes the workspace keeps.
  await expect
    .poll(() => page.evaluate(() => document.fonts.load('16px "wsd-file-KaTeX-Main-Italic.ttf"').then((f) => f.length)))
    .toBe(1);
  await page.getByRole("dialog", { name: "Settings" }).getByRole("button", { name: /^Save/ }).click();
  await expectFile(page, ".workspace-md/settings.json", (t) => !!t && t.includes('"file:KaTeX-Main-Italic.ttf"'));
});

test("an Obsidian canvas opens, and a card moved on it is saved with everything else kept", async ({ page }) => {
  const canvas = {
    nodes: [
      { id: "a1", type: "text", text: "Idea", x: 0, y: 0, width: 200, height: 100 },
      { id: "b2", type: "text", text: "Plan", x: 400, y: 0, width: 200, height: 100, pluginData: { keep: true } },
    ],
    edges: [{ id: "e1", fromNode: "a1", toNode: "b2", label: "leads to" }],
    metadata: { version: "1.0" },
  };
  await seed(page, { "Board.canvas": JSON.stringify(canvas, null, "\t") });
  await page.goto("/local/note/Board.canvas");
  const board = page.getByTestId("canvas");
  await expect(board.locator("[data-node]")).toHaveCount(2);
  await expect(board.getByText("leads to")).toBeVisible();
  const card = board.locator('[data-node="a1"]');
  const box = (await card.boundingBox())!;
  await page.mouse.move(box.x + 40, box.y + 30);
  await page.mouse.down();
  await page.mouse.move(box.x + 140, box.y + 130, { steps: 8 });
  await page.mouse.up();
  const saved = await expectFile(page, "Board.canvas", (t) => !!t && JSON.parse(t).nodes[0].x !== 0);
  const out = JSON.parse(saved!);
  expect(out.metadata).toEqual({ version: "1.0" });
  expect(out.nodes[1].pluginData).toEqual({ keep: true });
  expect(out.edges[0].label).toBe("leads to");
});

test("moving a card on a database board rewrites that note's status", async ({ page }) => {
  await page.evaluate(() => {
    localStorage.setItem("websidian:beta", "true");
    localStorage.setItem("websidian:beta:base", "false");
  });
  await seed(page, {
    "Books/Dune.md": "---\nstatus: reading\n---\nSand\n",
    "Books/Emma.md": "---\nstatus: done\n---\n",
    "Reading.md": "# Reading\n\n```base\nfrom: Books\nview: board\ncolumns: todo, reading, done\n```\n",
  });
  await page.goto("/local/note/Reading.md");
  const view = page.locator("section.wsd-base");
  await expect(view.locator('[data-column="reading"]')).toContainText("Dune");
  await view.getByLabel("Move Dune to").selectOption("done");
  await expectFile(page, "Books/Dune.md", (t) => t === "---\nstatus: done\n---\nSand\n");
  expect(await readFile(page, "Reading.md")).toContain("view: board");
});
