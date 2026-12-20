import { expect, test } from "@playwright/test";

import { expectFile, openLocal, readFile, seed } from "./local";

// Workspace Protocol in the local workspace: written, found, changed and
// removed through the screens, and checked against the file it is kept in.

const SHOTS = process.env.PROTOCOL_SHOTS;

test.beforeEach(async ({ page }) => {
  await openLocal(page);
});

async function filesIn(page: import("@playwright/test").Page): Promise<string[]> {
  return page.evaluate(async () => {
    const d = await new Promise<IDBDatabase>((res, rej) => {
      const r = indexedDB.open("websidian-local", 2);
      r.onsuccess = () => res(r.result);
      r.onerror = () => rej(r.error);
    });
    const keys = await new Promise<IDBValidKey[]>((res) => {
      const g = d.transaction("files").objectStore("files").getAllKeys();
      g.onsuccess = () => res(g.result);
    });
    d.close();
    return keys.map(String).filter((k) => k.startsWith(".workspace-md/protocols/"));
  });
}

test("a protocol is written, filtered, archived and deleted from its screen", async ({ page }) => {
  await page.goto("/local/protocols");
  await expect(page.getByRole("heading", { name: "Protocol", level: 1 })).toBeVisible();
  await expect(page.getByText("No protocols yet.")).toBeVisible();
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/protocols-empty.png` });

  // Write one.
  await page.getByRole("button", { name: "New protocol" }).first().click();
  await page.getByLabel("Name", { exact: true }).fill("Naming notes");
  await page.getByLabel("Summary").fill("How a note is named");
  await page.getByLabel("Type", { exact: true }).selectOption("constraint");
  await page.getByLabel("Status", { exact: true }).selectOption("active");
  await page.getByRole("textbox", { name: "Text (Markdown)" }).fill("- Name a note by its subject.\n- Never use a date alone.");
  await page.getByRole("tab", { name: "Preview" }).click();
  await expect(page.locator("form").getByText("Name a note by its subject.")).toBeVisible();
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/protocols-editor.png`, fullPage: true });
  await page.getByRole("button", { name: "Save", exact: true }).click();

  // Its own page, with what was written.
  await expect(page.getByRole("heading", { name: "Naming notes", level: 1 })).toBeVisible();
  await expect(page.getByText("Sent to MCP clients")).toBeVisible();
  await expect(page.getByText("The local workspace keeps no history of protocols.")).toBeVisible();
  const [path] = await filesIn(page);
  expect(path).toMatch(/^\.workspace-md\/protocols\/naming-notes-[0-9a-z]{4}\.md$/);
  const text = await readFile(page, path);
  expect(text).toContain("name: Naming notes");
  expect(text).toContain("type: constraint");
  expect(text).toContain("version: 1");
  expect(text).toContain("- Name a note by its subject.");

  // A second one with the same scope and priority is flagged before saving.
  await page.getByRole("button", { name: "All protocols" }).click();
  await page.getByRole("button", { name: "New protocol" }).first().click();
  await page.getByLabel("Name", { exact: true }).fill("Daily notes");
  await page.getByLabel("Status", { exact: true }).selectOption("active");
  await expect(page.getByText(/Same scope and priority as “Naming notes”/)).toBeVisible();
  await page.getByLabel("Applies to", { exact: true }).fill("Daily");
  await expect(page.getByText(/Same scope and priority/)).toHaveCount(0);
  await page.getByRole("textbox", { name: "Text (Markdown)" }).fill("Title a daily note with its date.");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Daily notes", level: 1 })).toBeVisible();

  // The list: two active, filters and search narrow it.
  await page.getByRole("button", { name: "All protocols" }).click();
  await expect(page.getByText("2 active")).toBeVisible();
  await expect(page.getByText("Consistent")).toBeVisible();
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/protocols-list.png`, fullPage: true });
  if (SHOTS) {
    const phone = await page.context().newPage();
    await phone.setViewportSize({ width: 390, height: 844 });
    await phone.goto("/local/protocols");
    await expect(phone.getByText("2 active")).toBeVisible();
    await phone.waitForTimeout(800);
    await phone.screenshot({ path: `${SHOTS}/protocols-phone.png` });
    await phone.close();
  }
  await page.getByRole("group", { name: "Type" }).getByRole("button", { name: "Constraint" }).click();
  await expect(page.getByRole("button", { name: /Naming notes/ })).toBeVisible();
  await expect(page.getByRole("button", { name: /Daily notes/ })).toHaveCount(0);
  await page.getByRole("group", { name: "Type" }).getByRole("button", { name: "All" }).click();
  await page.getByLabel("Search names and text").fill("daily date");
  await expect(page.getByRole("button", { name: /Daily notes/ })).toBeVisible();
  await expect(page.getByRole("button", { name: /Naming notes/ })).toHaveCount(0);
  await page.getByLabel("Search names and text").fill("");

  // Edit: the version moves on.
  await page.getByRole("button", { name: /Naming notes/ }).click();
  await page.getByRole("button", { name: "Edit" }).click();
  await page.getByLabel("Priority", { exact: true }).fill("70");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Naming notes", level: 1 })).toBeVisible();
  await expectFile(page, path, (t) => !!t && t.includes("priority: 70") && t.includes("version: 2"));
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/protocols-detail.png`, fullPage: true });

  // Archive, then delete.
  await page.getByRole("button", { name: "Archive" }).click();
  await expectFile(page, path, (t) => !!t && t.includes("status: archived") && t.includes("version: 3"));
  page.once("dialog", (d) => d.accept());
  await page.getByRole("button", { name: "Delete", exact: true }).filter({ hasText: "Delete" }).click();
  await expect(page.getByText("1 active")).toBeVisible();
  await expect.poll(() => filesIn(page)).toHaveLength(1);
});

test("a change made elsewhere since the editor opened is not overwritten", async ({ page }) => {
  const file = (version: number, content: string) =>
    `---\nname: Rule\ntype: core\ndescription: ""\nscope: /\npriority: 50\nstatus: active\nversion: ${version}\ncreated_at: 2026-12-19T00:00:00.000Z\nupdated_at: 2026-12-19T00:00:00.000Z\n---\n${content}\n`;
  const path = ".workspace-md/protocols/rule.md";
  await seed(page, { [path]: file(1, "Original.") });
  await page.goto("/local/protocols?id=rule&edit=1");
  await expect(page.getByLabel("Name", { exact: true })).toHaveValue("Rule");

  // Another tab, or an agent, saves version 2 meanwhile.
  await seed(page, { [path]: file(2, "Changed elsewhere.") });

  await page.getByRole("textbox", { name: "Text (Markdown)" }).fill("Mine.");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByRole("alert").filter({ hasText: "changed somewhere else" })).toBeVisible();
  await expect(page.getByRole("textbox", { name: "Text (Markdown)" })).toHaveValue("Mine.");
  expect(await readFile(page, path)).toContain("Changed elsewhere.");
});

test("an unreadable protocol file is reported, not hidden", async ({ page }) => {
  await seed(page, { ".workspace-md/protocols/broken.md": "no frontmatter here" });
  await page.goto("/local/protocols");
  await expect(page.getByText("Has errors")).toBeVisible();
  await expect(page.getByText(".workspace-md/protocols/broken.md could not be read")).toBeVisible();
});
