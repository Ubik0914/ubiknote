import { afterEach, describe, expect, it, vi } from "vitest";

import { checkRateLimit, enforceRateLimit } from "./rate-limit";

// Each test uses a unique key so the module-level window map doesn't bleed
// between cases.
let n = 0;
const key = () => `test-key-${n++}`;

afterEach(() => {
  vi.useRealTimers();
});

describe("checkRateLimit", () => {
  it("allows requests up to the limit, then blocks", () => {
    const k = key();
    expect(checkRateLimit(k, 3, 60_000).ok).toBe(true);
    expect(checkRateLimit(k, 3, 60_000).ok).toBe(true);
    expect(checkRateLimit(k, 3, 60_000).ok).toBe(true);
    const blocked = checkRateLimit(k, 3, 60_000);
    expect(blocked.ok).toBe(false);
    expect(blocked.retryAfterSeconds).toBeGreaterThanOrEqual(1);
  });

  it("tracks each key independently", () => {
    const a = key();
    const b = key();
    expect(checkRateLimit(a, 1, 60_000).ok).toBe(true);
    expect(checkRateLimit(a, 1, 60_000).ok).toBe(false);
    // b is untouched.
    expect(checkRateLimit(b, 1, 60_000).ok).toBe(true);
  });

  it("frees the budget after the window elapses", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-01-01T00:00:00Z"));
    const k = key();
    expect(checkRateLimit(k, 1, 1_000).ok).toBe(true);
    expect(checkRateLimit(k, 1, 1_000).ok).toBe(false);
    vi.advanceTimersByTime(1_500);
    expect(checkRateLimit(k, 1, 1_000).ok).toBe(true);
  });
});

describe("enforceRateLimit", () => {
  // With no Upstash env configured it must degrade to the in-memory limiter.
  it("falls back to the in-memory limiter when no shared store is set", async () => {
    delete process.env.UPSTASH_REDIS_REST_URL;
    delete process.env.UPSTASH_REDIS_REST_TOKEN;
    const k = key();
    expect((await enforceRateLimit(k, 1, 60_000)).ok).toBe(true);
    expect((await enforceRateLimit(k, 1, 60_000)).ok).toBe(false);
  });
});
