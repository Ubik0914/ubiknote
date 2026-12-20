// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import type { LocalBackendInfo } from "@/lib/workspace/local-store";
import { LOCAL_OWNER, LOCAL_REPO } from "@/lib/workspace/workspace-ref";

const push = vi.fn();
const toast = vi.fn();
const openRememberedFolder = vi.fn();
const chooseBrowserStorage = vi.fn();
let info: LocalBackendInfo;

vi.mock("next/navigation", () => ({ useRouter: () => ({ push }) }));
vi.mock("@/components/toast", () => ({ useToast: () => ({ toast }) }));
vi.mock("@/components/use-local-backend", () => ({ useLocalBackendInfo: () => info }));
vi.mock("@/lib/workspace/local-store", () => ({
  openRememberedFolder: (id: string) => openRememberedFolder(id),
  chooseBrowserStorage: () => chooseBrowserStorage(),
}));

const { ProfileSwitcher } = await import("@/components/profile-switcher");

const FOLDERS = [
  { id: "a", name: "Vault A", lastOpenedAt: 1 },
  { id: "b", name: "Vault B", lastOpenedAt: 2 },
];
const REPOS = [{ owner: "octo", repo: "notes", fullName: "octo/notes", private: false }];

function backend(over: Partial<LocalBackendInfo> = {}): LocalBackendInfo {
  return {
    kind: "idb",
    folderName: null,
    folderId: null,
    folders: FOLDERS,
    pendingReconnectName: null,
    chosen: true,
    resolved: true,
    ...over,
  };
}

function rows() {
  return screen.getAllByRole("listitem").map((li) => li.textContent);
}

async function choose(name: RegExp) {
  vi.useFakeTimers();
  fireEvent.click(screen.getByRole("button", { name }));
  await act(async () => {
    await vi.runAllTimersAsync();
  });
  vi.useRealTimers();
}

beforeAll(() => {
  Element.prototype.scrollIntoView = () => {};
});
beforeEach(() => {
  push.mockReset();
  toast.mockReset();
  openRememberedFolder.mockReset();
  chooseBrowserStorage.mockReset();
});
afterEach(cleanup);

describe("ProfileSwitcher", () => {
  it("lists browser storage, each remembered folder (most recent first) and the repositories", () => {
    info = backend({ kind: "fs", folderId: "b", folderName: "Vault B" });
    render(<ProfileSwitcher onClose={() => {}} owner={LOCAL_OWNER} repo={LOCAL_REPO} repos={REPOS} />);

    expect(rows()).toEqual([
      "Local workspaceIn this browser",
      "Vault BFolder on this deviceOpen",
      "Vault AFolder on this device",
      "notesocto",
    ]);
  });

  it("opens a remembered folder and goes to the local workspace", async () => {
    info = backend();
    openRememberedFolder.mockResolvedValue(true);
    render(<ProfileSwitcher onClose={() => {}} owner="octo" repo="notes" repos={REPOS} />);

    await choose(/Vault A/);

    expect(openRememberedFolder).toHaveBeenCalledWith("a");
    expect(push).toHaveBeenCalledWith("/local");
  });

  it("says so, and stays put, when the folder cannot be opened", async () => {
    info = backend();
    openRememberedFolder.mockResolvedValue(false);
    render(<ProfileSwitcher onClose={() => {}} owner="octo" repo="notes" repos={REPOS} />);

    await choose(/Vault A/);

    expect(push).not.toHaveBeenCalled();
    expect(toast).toHaveBeenCalledWith("error", expect.stringContaining("Vault A"));
  });

  it("switches from a folder to browser storage", async () => {
    info = backend({ kind: "fs", folderId: "b", folderName: "Vault B" });
    render(<ProfileSwitcher onClose={() => {}} owner={LOCAL_OWNER} repo={LOCAL_REPO} repos={REPOS} />);

    await choose(/Local workspace/);

    expect(chooseBrowserStorage).toHaveBeenCalled();
    expect(push).toHaveBeenCalledWith("/local");
  });

  it("leaves the storage question to the local workspace when nothing has been chosen", async () => {
    info = backend({ chosen: false, folders: [] });
    render(<ProfileSwitcher onClose={() => {}} owner="octo" repo="notes" repos={REPOS} />);

    await choose(/Local workspace/);

    expect(chooseBrowserStorage).not.toHaveBeenCalled();
    expect(push).toHaveBeenCalledWith("/local");
  });
});
