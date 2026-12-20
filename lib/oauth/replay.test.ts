import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { consumeOnce, resetReplayMemory } from "./replay";

const originalUrl = process.env.UPSTASH_REDIS_REST_URL;
const originalToken = process.env.UPSTASH_REDIS_REST_TOKEN;

beforeEach(() => {
  // Exercise the per-instance fallback: the shared-store path is the same
  // decision with an Upstash round-trip in front of it.
  delete process.env.UPSTASH_REDIS_REST_URL;
  delete process.env.UPSTASH_REDIS_REST_TOKEN;
  resetReplayMemory();
});

afterEach(() => {
  process.env.UPSTASH_REDIS_REST_URL = originalUrl;
  process.env.UPSTASH_REDIS_REST_TOKEN = originalToken;
});

describe("consumeOnce", () => {
  it("accepts a code the first time and refuses the replay", async () => {
    expect(await consumeOnce("code-1", 60_000)).toBe(true);
    expect(await consumeOnce("code-1", 60_000)).toBe(false);
  });

  it("tracks codes independently", async () => {
    expect(await consumeOnce("code-1", 60_000)).toBe(true);
    expect(await consumeOnce("code-2", 60_000)).toBe(true);
  });

  it("lets an id through again once its window has passed", async () => {
    expect(await consumeOnce("code-1", 1)).toBe(true);
    await new Promise((resolve) => setTimeout(resolve, 5));
    // The code itself has its own 60s expiry, so this is only about not
    // growing the memory forever — the sealed code is long dead by here.
    expect(await consumeOnce("code-1", 1)).toBe(true);
  });
});
