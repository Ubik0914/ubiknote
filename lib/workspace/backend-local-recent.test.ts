import { describe, expect, it, vi } from "vitest";

// #881: the local workspace has no commits, so "recently updated" is each
// file's last write.

vi.mock("@/lib/workspace/local-store", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/workspace/local-store")>()),
  listFiles: vi.fn(async () => [
    { path: "a.md", content: "", updatedAt: Date.UTC(2026, 11, 1) },
    { path: "b.md", content: "", updatedAt: Date.UTC(2026, 11, 14, 9) },
    { path: "c.md", content: "", updatedAt: 0 },
  ]),
}));

const { localBackend } = await import("@/lib/workspace/backend-local");

describe("localBackend.recentFiles", () => {
  it("dates each file by its last write", async () => {
    expect(await localBackend.recentFiles("__local__", "__local__")).toEqual({
      "a.md": "2026-12-01T00:00:00.000Z",
      "b.md": "2026-12-14T09:00:00.000Z",
    });
  });
});
