import { beforeEach, describe, expect, it, vi } from "vitest";

import { STALE_AFTER_MS, type PresenceEntry } from "@/lib/workspace/presence";
import { recordPresence, resetPresenceMemory } from "@/lib/workspace/presence-store";

const SHA = "c".repeat(40);

function entry(login: string, client: string, at: number): PresenceEntry {
  return { login, client, path: "a.md", state: "viewing", sha: SHA, at };
}

describe("recordPresence (in-memory)", () => {
  beforeEach(() => {
    resetPresenceMemory();
    vi.unstubAllEnvs();
    vi.stubEnv("UPSTASH_REDIS_REST_URL", "");
    vi.stubEnv("UPSTASH_REDIS_REST_TOKEN", "");
  });

  it("returns everyone on the repository, the caller included", async () => {
    await recordPresence("o", "r", "alice", "client-aaaa", entry("alice", "client-aaaa", 100), 100);
    const all = await recordPresence("o", "r", "bob", "client-bbbb", entry("bob", "client-bbbb", 110), 110);
    expect(all.map((e) => e.login).sort()).toEqual(["alice", "bob"]);
  });

  it("keeps repositories apart, case-insensitively", async () => {
    await recordPresence("O", "R", "alice", "client-aaaa", entry("alice", "client-aaaa", 100), 100);
    const same = await recordPresence("o", "r", "bob", "client-bbbb", entry("bob", "client-bbbb", 100), 100);
    const other = await recordPresence("o", "x", "bob", "client-bbbb", entry("bob", "client-bbbb", 100), 100);
    expect(same).toHaveLength(2);
    expect(other).toHaveLength(1);
  });

  it("forgets a tab that leaves, and one that went quiet", async () => {
    await recordPresence("o", "r", "alice", "client-aaaa", entry("alice", "client-aaaa", 100), 100);
    await recordPresence("o", "r", "bob", "client-bbbb", entry("bob", "client-bbbb", 100), 100);
    const afterLeave = await recordPresence("o", "r", "alice", "client-aaaa", null, 200);
    expect(afterLeave.map((e) => e.login)).toEqual(["bob"]);
    const later = 100 + STALE_AFTER_MS + 1;
    const quiet = await recordPresence("o", "r", "carol", "client-cccc", entry("carol", "client-cccc", later), later);
    expect(quiet.map((e) => e.login)).toEqual(["carol"]);
  });

  it("falls back to memory when the shared store fails", async () => {
    vi.stubEnv("UPSTASH_REDIS_REST_URL", "https://redis.invalid");
    vi.stubEnv("UPSTASH_REDIS_REST_TOKEN", "t");
    const fetchMock = vi.spyOn(globalThis, "fetch").mockRejectedValue(new Error("down"));
    const all = await recordPresence("o", "r", "alice", "client-aaaa", entry("alice", "client-aaaa", 100), 100);
    expect(all).toHaveLength(1);
    fetchMock.mockRestore();
  });

  it("reads and writes the shared store in one round trip when it is up", async () => {
    vi.stubEnv("UPSTASH_REDIS_REST_URL", "https://redis.example");
    vi.stubEnv("UPSTASH_REDIS_REST_TOKEN", "t");
    const stored = entry("bob", "client-bbbb", 100);
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(
        JSON.stringify([
          { result: 1 },
          { result: 1 },
          { result: ["bob:client-bbbb", JSON.stringify(stored), "bad:field", "{"] },
        ]),
      ),
    );
    const all = await recordPresence("o", "r", "alice", "client-aaaa", entry("alice", "client-aaaa", 100), 100);
    expect(all).toEqual([stored]);
    const firstBody = JSON.parse(String(fetchMock.mock.calls[0][1]?.body));
    expect(firstBody[0][0]).toBe("HSET");
    expect(firstBody[2]).toEqual(["HGETALL", "presence:o/r"]);
    fetchMock.mockRestore();
  });
});
