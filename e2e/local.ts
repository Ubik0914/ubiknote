import { expect, type Page } from "@playwright/test";

// The local workspace, as these tests use it: opened in this browser's
// storage, with notes written straight into its IndexedDB store.

const DB = "websidian-local";

/** Open the local workspace in this browser's storage. */
export async function openLocal(page: Page): Promise<void> {
  await page.goto("/local", { waitUntil: "networkidle" });
  const choice = page.getByText("This browser's storage");
  if ((await choice.count()) > 0) {
    await choice.first().click();
    await page.waitForLoadState("networkidle");
  }
  // The workspace is open once its store exists (the welcome note is in it).
  await expect.poll(() => readFile(page, "Welcome.md").then((t) => t !== null).catch(() => false), { timeout: 20_000 }).toBe(true);
}

/** Write files into the local workspace's store. */
export async function seed(page: Page, files: Record<string, string>): Promise<void> {
  await page.evaluate(
    async ({ db, files }) => {
      const d = await new Promise<IDBDatabase>((res, rej) => {
        const r = indexedDB.open(db, 2);
        r.onupgradeneeded = () => {
          const x = r.result;
          if (!x.objectStoreNames.contains("files")) x.createObjectStore("files", { keyPath: "path" });
          if (!x.objectStoreNames.contains("media")) x.createObjectStore("media", { keyPath: "path" });
        };
        r.onsuccess = () => res(r.result);
        r.onerror = () => rej(r.error);
      });
      await new Promise<void>((res, rej) => {
        const t = d.transaction("files", "readwrite");
        for (const [path, content] of Object.entries(files)) t.objectStore("files").put({ path, content, updatedAt: Date.now() });
        t.oncomplete = () => res();
        t.onerror = () => rej(t.error);
      });
      d.close();
    },
    { db: DB, files },
  );
}

/** A file's text in the local workspace's store, or null. */
export async function readFile(page: Page, path: string): Promise<string | null> {
  return page.evaluate(
    async ({ db, path }) => {
      const d = await new Promise<IDBDatabase>((res, rej) => {
        const r = indexedDB.open(db, 2);
        r.onsuccess = () => res(r.result);
        r.onerror = () => rej(r.error);
      });
      const v = await new Promise<{ content: string } | undefined>((res) => {
        const g = d.transaction("files").objectStore("files").get(path);
        g.onsuccess = () => res(g.result as { content: string } | undefined);
      });
      d.close();
      return v ? v.content : null;
    },
    { db: DB, path },
  );
}

/** Wait until a file in the store says what `check` wants. */
export async function expectFile(page: Page, path: string, check: (text: string | null) => boolean): Promise<string | null> {
  let last: string | null = null;
  await expect
    .poll(async () => {
      last = await readFile(page, path);
      return check(last);
    }, { timeout: 15_000 })
    .toBe(true)
    .catch((e: Error) => {
      throw new Error(`${path} never matched; last seen:\n${String(last)}\n${e.message}`);
    });
  return last;
}

/** Select `text` in the note's read view, as a drag would. */
export async function selectText(page: Page, text: string): Promise<void> {
  const found = await page.evaluate((t) => {
    const art = document.querySelector("article.websidian-prose");
    if (!art) return false;
    const w = document.createTreeWalker(art, NodeFilter.SHOW_TEXT);
    for (let n = w.nextNode(); n; n = w.nextNode()) {
      const i = (n as Text).data.indexOf(t);
      if (i >= 0) {
        const r = document.createRange();
        r.setStart(n, i);
        r.setEnd(n, i + t.length);
        const s = getSelection()!;
        s.removeAllRanges();
        s.addRange(r);
        return true;
      }
    }
    return false;
  }, text);
  expect(found).toBe(true);
}
