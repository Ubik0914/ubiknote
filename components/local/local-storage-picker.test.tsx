import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

// The real module opens IndexedDB at import time to look for a linked folder,
// which jsdom has none of. Only the picker's own markup is under test here.
vi.mock("@/lib/workspace/local-store", () => ({
  chooseBrowserStorage: vi.fn(),
  connectFolder: vi.fn(),
  forgetRememberedFolder: vi.fn(),
  isFolderPickerSupported: () => true,
  openRememberedFolder: vi.fn(),
}));

import { LocalStoragePicker } from "@/components/local/local-storage-picker";
import type { LocalBackendInfo } from "@/lib/workspace/local-store";

const UNCHOSEN: LocalBackendInfo = {
  kind: "idb",
  folderName: null,
  folderId: null,
  folders: [],
  pendingReconnectName: null,
  chosen: false,
  resolved: true,
};

describe("LocalStoragePicker", () => {
  // The regression this file exists for. The picker stands in for the entire
  // workspace shell, sidebar included — and the sidebar is the only place the
  // switch to the GitHub workspace lives. Shipped without a way out, it was a
  // room with no doors: "/" sends you back into your last workspace, so anyone
  // whose last workspace was the local one arrived here and stayed.
  it("always offers a way out of the local workspace", () => {
    render(<LocalStoragePicker backend={UNCHOSEN} />);
    const out = screen
      .getAllByRole("link")
      .map((a) => a.getAttribute("href"));
    expect(out).toContain("/");
    expect(out).toContain("/docs");
  });

  it("offers both stores, folder first", () => {
    render(<LocalStoragePicker backend={UNCHOSEN} />);
    const titles = screen
      .getAllByRole("button")
      .map((b) => b.textContent ?? "");
    expect(titles[0]).toContain("A folder on this device");
    expect(titles[1]).toContain("This browser's storage");
  });

  it("puts the folders this browser knows ahead of both", () => {
    render(
      <LocalStoragePicker
        backend={{
          ...UNCHOSEN,
          folders: [
            { id: "a", name: "Life", lastOpenedAt: 2 },
            { id: "b", name: "WORK", lastOpenedAt: 1 },
          ],
        }}
      />,
    );
    const titles = screen.getAllByRole("button").map((b) => b.textContent ?? "");
    expect(titles[0]).toContain("Life");
    expect(titles[2]).toContain("WORK");
    expect(titles[4]).toContain("Another folder on this device");
  });

  // Opened once by mistake, offered first on this screen for good — unless
  // there is a way to take it off the list. Nothing on disk is touched.
  it("offers to stop remembering one", () => {
    render(
      <LocalStoragePicker
        backend={{ ...UNCHOSEN, folders: [{ id: "a", name: "Life", lastOpenedAt: 2 }] }}
      />,
    );
    expect(screen.getByRole("button", { name: "Stop offering “Life”" })).toBeTruthy();
  });
});
