import { beforeEach, describe, expect, it } from "vitest";

import { asLocalFile } from "@/lib/workspace/local-store-idb";
import {
  clearRecoveryMark,
  keysToClear,
  nextRecoveryLevel,
  resetLocalWorkspaceState,
  withTimeout,
} from "@/lib/workspace/local-recovery";

const KEYS = [
  "websidian:localBackend",
  "websidian:openDirs:__local__/__local__",
  "websidian:lastView:__local__/__local__",
  "websidian:openDirs:octo/notes",
  "websidian:draft:__local__/__local__:a.md",
  "websidian:theme",
  "websidian:keybindings",
  "websidian:pendingToast",
  "vaulter:last-vault",
  "someone-else:key",
];

describe("keysToClear", () => {
  it("first clears only the local workspace's own state", () => {
    expect(keysToClear(KEYS, 1)).toEqual([
      "websidian:localBackend",
      "websidian:openDirs:__local__/__local__",
      "websidian:lastView:__local__/__local__",
    ]);
  });

  it("then the app's settings too — never drafts, a pending toast, or other sites' keys", () => {
    const cleared = keysToClear(KEYS, 2);
    expect(cleared).toContain("websidian:theme");
    expect(cleared).toContain("websidian:keybindings");
    expect(cleared).toContain("websidian:openDirs:octo/notes");
    expect(cleared).toContain("vaulter:last-vault");
    expect(cleared).not.toContain("websidian:draft:__local__/__local__:a.md");
    expect(cleared).not.toContain("websidian:pendingToast");
    expect(cleared).not.toContain("someone-else:key");
  });
});

describe("nextRecoveryLevel", () => {
  beforeEach(() => {
    sessionStorage.clear();
    localStorage.clear();
  });

  it("escalates once, then gives up within a run", async () => {
    expect(nextRecoveryLevel()).toBe(1);
    sessionStorage.setItem("websidian:localRecovery", JSON.stringify({ count: 1, at: Date.now() }));
    expect(nextRecoveryLevel()).toBe(2);
    sessionStorage.setItem("websidian:localRecovery", JSON.stringify({ count: 2, at: Date.now() }));
    expect(nextRecoveryLevel()).toBeNull();
    clearRecoveryMark();
    expect(nextRecoveryLevel()).toBe(1);
  });

  it("treats an old run as over", () => {
    sessionStorage.setItem(
      "websidian:localRecovery",
      JSON.stringify({ count: 2, at: Date.now() - 10 * 60_000 }),
    );
    expect(nextRecoveryLevel()).toBe(1);
  });

  it("reads a mangled mark as no run at all", () => {
    sessionStorage.setItem("websidian:localRecovery", "{not json");
    expect(nextRecoveryLevel()).toBe(1);
  });
});

describe("resetLocalWorkspaceState", () => {
  beforeEach(() => {
    sessionStorage.clear();
    localStorage.clear();
    for (const k of KEYS) localStorage.setItem(k, "x");
    localStorage.setItem("vaulter:last-vault", JSON.stringify({ owner: "__local__", repo: "__local__" }));
  });

  it("level 1 keeps settings and drafts, drops the store choice and the last place", async () => {
    await resetLocalWorkspaceState(1);
    expect(localStorage.getItem("websidian:localBackend")).toBeNull();
    expect(localStorage.getItem("vaulter:last-vault")).toBeNull();
    expect(localStorage.getItem("websidian:theme")).toBe("x");
    expect(localStorage.getItem("websidian:draft:__local__/__local__:a.md")).toBe("x");
  });

  it("level 2 drops settings, keeps drafts", async () => {
    await resetLocalWorkspaceState(2);
    expect(localStorage.getItem("websidian:theme")).toBeNull();
    expect(localStorage.getItem("websidian:draft:__local__/__local__:a.md")).toBe("x");
    expect(localStorage.getItem("someone-else:key")).toBe("x");
  });
});

describe("withTimeout", () => {
  it("rejects a promise that never settles", async () => {
    await expect(withTimeout(new Promise(() => {}), 10, "Never")).rejects.toThrow(/Never/);
  });
  it("passes a prompt answer through", async () => {
    await expect(withTimeout(Promise.resolve(3), 1000, "x")).resolves.toBe(3);
  });
});

describe("asLocalFile", () => {
  it("takes a well-formed record", () => {
    expect(asLocalFile({ path: "a.md", content: "hi", updatedAt: 5 })).toEqual({
      path: "a.md",
      content: "hi",
      updatedAt: 5,
    });
  });
  it("leaves out records not in a file's shape", () => {
    expect(asLocalFile(null)).toBeNull();
    expect(asLocalFile({ path: 3, content: "x" })).toBeNull();
    expect(asLocalFile({ path: "a.md" })).toBeNull();
    expect(asLocalFile({ path: "", content: "x" })).toBeNull();
  });
  it("mends a missing timestamp rather than dropping the file", () => {
    expect(asLocalFile({ path: "a.md", content: "x" })?.updatedAt).toBe(0);
  });
});
