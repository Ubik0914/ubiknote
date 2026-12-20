import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { notifyPublishTouched, readPublishState } from "@/lib/publish/publish-client";

type Call = { url: string; body?: Record<string, unknown> };

function mockFetch(config: object, pages: string[]) {
  const calls: Call[] = [];
  vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
    calls.push({ url, body: init?.body ? JSON.parse(String(init.body)) : undefined });
    if (!init?.method) return new Response(JSON.stringify({ available: true, config, pages }));
    return new Response(JSON.stringify({ config, pages }));
  });
  return calls;
}

describe("notifyPublishTouched", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.stubGlobal("window", globalThis);
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("refreshes only the published or covered notes, once the saves go quiet", async () => {
    const calls = mockFetch({ notes: [], folders: ["Blog"], indexable: false, branch: "main" }, ["Old.md"]);
    await readPublishState("a", "r1", true);
    notifyPublishTouched("a", "r1", "main", ["Blog/x.md"]);
    notifyPublishTouched("a", "r1", "main", ["Private.md", "Old.md"]);
    expect(calls.filter((c) => c.body).length).toBe(0);
    await vi.advanceTimersByTimeAsync(2000);
    const posts = calls.filter((c) => c.body);
    expect(posts).toHaveLength(1);
    expect(posts[0].body).toMatchObject({ action: "refresh", paths: ["Blog/x.md", "Old.md"] });
  });

  it("does nothing for a workspace that publishes nothing, or for another branch", async () => {
    const calls = mockFetch({ notes: ["A.md"], folders: [], indexable: false, branch: "main" }, ["A.md"]);
    await readPublishState("a", "r2", true);
    notifyPublishTouched("a", "r2", "dev", ["A.md"]);
    await vi.advanceTimersByTimeAsync(2000);
    expect(calls.filter((c) => c.body)).toHaveLength(0);

    const none = mockFetch({ notes: [], folders: [], indexable: false, branch: "" }, []);
    await readPublishState("a", "r3", true);
    notifyPublishTouched("a", "r3", "main", ["A.md"]);
    await vi.advanceTimersByTimeAsync(2000);
    expect(none.filter((c) => c.body)).toHaveLength(0);
  });

  it("re-copies everything after a move", async () => {
    const calls = mockFetch({ notes: ["A.md"], folders: [], indexable: false, branch: "main" }, ["A.md"]);
    await readPublishState("a", "r4", true);
    notifyPublishTouched("a", "r4", "main", "all");
    await vi.advanceTimersByTimeAsync(2000);
    expect(calls.filter((c) => c.body).map((c) => c.body!.action)).toEqual(["sync"]);
  });
});
