import { describe, expect, it, vi } from "vitest";

import { fetchWhileGitBusy, isGitStorageBusy } from "./git-busy";

const busy = () => Response.json({ message: "GitRPC::BadObjectState" }, { status: 422 });
const ok = () => Response.json({ content: { sha: "abc" } }, { status: 200 });
const noWait = () => Promise.resolve();

describe("isGitStorageBusy", () => {
  it("recognises GitHub's git storage errors and nothing else", () => {
    expect(isGitStorageBusy("GitRPC::BadObjectState")).toBe(true);
    expect(isGitStorageBusy("GitRPC::Timeout")).toBe(true);
    expect(isGitStorageBusy("is at abc but expected def")).toBe(false);
    expect(isGitStorageBusy(undefined)).toBe(false);
  });
});

describe("fetchWhileGitBusy", () => {
  it("sends again while the storage is busy, and returns the answer that gets through", async () => {
    const send = vi.fn().mockResolvedValueOnce(busy()).mockResolvedValueOnce(busy()).mockResolvedValueOnce(ok());

    const res = await fetchWhileGitBusy(send, [1, 1, 1], noWait);

    expect(res.status).toBe(200);
    expect(send).toHaveBeenCalledTimes(3);
  });

  it("gives up after the last retry with the busy answer, its body still readable", async () => {
    const send = vi.fn().mockImplementation(() => Promise.resolve(busy()));

    const res = await fetchWhileGitBusy(send, [1, 1, 1], noWait);

    expect(send).toHaveBeenCalledTimes(4);
    expect(await res.json()).toEqual({ message: "GitRPC::BadObjectState" });
  });

  it("does not send again for an error about the request itself", async () => {
    const conflict = Response.json({ message: "is at abc but expected def" }, { status: 409 });
    const send = vi.fn().mockResolvedValue(conflict);

    const res = await fetchWhileGitBusy(send, [1, 1, 1], noWait);

    expect(res.status).toBe(409);
    expect(send).toHaveBeenCalledTimes(1);
  });
});
