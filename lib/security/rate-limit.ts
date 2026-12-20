import "server-only";

/**
 * Best-effort sliding-window rate limiter (VAULT-007).
 *
 * State is per server instance, so on serverless platforms each warm instance
 * enforces the limit independently. That still caps the damage of a single
 * hot loop (the common abuse pattern) without adding infrastructure. For a
 * hard multi-instance guarantee, back this with a shared store such as
 * Upstash/Vercel KV — the call sites only depend on `checkRateLimit`, so the
 * implementation can be swapped without touching the routes.
 */

const windows = new Map<string, number[]>();

// Lazy cleanup guard so the map cannot grow without bound.
const MAX_TRACKED_KEYS = 10_000;

export type RateLimitResult = {
  ok: boolean;
  /** Seconds the caller should wait before retrying (when !ok). */
  retryAfterSeconds: number;
};

export function checkRateLimit(
  key: string,
  limit: number,
  windowMs: number,
): RateLimitResult {
  const now = Date.now();
  const cutoff = now - windowMs;

  if (windows.size > MAX_TRACKED_KEYS && !windows.has(key)) {
    for (const [k, stamps] of windows) {
      if (stamps.length === 0 || stamps[stamps.length - 1] < cutoff) {
        windows.delete(k);
      }
    }
  }

  const stamps = (windows.get(key) ?? []).filter((t) => t >= cutoff);

  if (stamps.length >= limit) {
    windows.set(key, stamps);
    const oldest = stamps[0];
    return {
      ok: false,
      retryAfterSeconds: Math.max(1, Math.ceil((oldest + windowMs - now) / 1000)),
    };
  }

  stamps.push(now);
  windows.set(key, stamps);
  return { ok: true, retryAfterSeconds: 0 };
}

/**
 * Optional shared-store limiter (VAULT-007 hardening, issue #169).
 *
 * When `UPSTASH_REDIS_REST_URL` + `UPSTASH_REDIS_REST_TOKEN` are set, the budget
 * is enforced in a shared Redis so all serverless instances count against one
 * window (a fixed window keyed by `floor(now / windowMs)`, the same scheme as
 * `@upstash/ratelimit`'s fixed window). Implemented against the Upstash REST API
 * directly so it needs no extra dependency. When the env is unset — or the store
 * is unreachable — it degrades to the per-instance in-memory limiter above, so a
 * transient Redis outage never hard-blocks writes.
 */
function upstashConfig(): { url: string; token: string } | null {
  const url = process.env.UPSTASH_REDIS_REST_URL;
  const token = process.env.UPSTASH_REDIS_REST_TOKEN;
  if (!url || !token) return null;
  return { url: url.replace(/\/$/, ""), token };
}

async function checkRateLimitShared(
  cfg: { url: string; token: string },
  key: string,
  limit: number,
  windowMs: number,
): Promise<RateLimitResult> {
  const now = Date.now();
  const bucket = Math.floor(now / windowMs);
  const windowEndMs = (bucket + 1) * windowMs;
  const redisKey = `rl:${key}:${bucket}`;

  // One round-trip: bump the counter and (re)arm the bucket's expiry.
  const res = await fetch(`${cfg.url}/pipeline`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${cfg.token}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify([
      ["INCR", redisKey],
      ["PEXPIRE", redisKey, windowMs],
    ]),
    cache: "no-store",
  });
  if (!res.ok) throw new Error(`Upstash ${res.status}`);

  const parsed = (await res.json()) as Array<{ result?: number; error?: string }>;
  const first = parsed[0];
  if (!first || first.error || typeof first.result !== "number") {
    throw new Error(first?.error ?? "Upstash malformed response");
  }

  const count = first.result;
  if (count > limit) {
    return {
      ok: false,
      retryAfterSeconds: Math.max(1, Math.ceil((windowEndMs - now) / 1000)),
    };
  }
  return { ok: true, retryAfterSeconds: 0 };
}

/**
 * Enforce a rate-limit budget, preferring the shared store when configured and
 * falling back to the in-memory limiter otherwise. Async; call sites `await` it.
 */
export async function enforceRateLimit(
  key: string,
  limit: number,
  windowMs: number,
): Promise<RateLimitResult> {
  const cfg = upstashConfig();
  if (cfg) {
    try {
      return await checkRateLimitShared(cfg, key, limit, windowMs);
    } catch {
      // Shared store unreachable — degrade to the per-instance limiter rather
      // than fail the request. Worst case we're back to best-effort per-node.
      return checkRateLimit(key, limit, windowMs);
    }
  }
  return checkRateLimit(key, limit, windowMs);
}

/** 429 response with a Retry-After header. */
export function rateLimitResponse(retryAfterSeconds: number): Response {
  return Response.json(
    { error: "Too many requests. Please slow down." },
    {
      status: 429,
      headers: { "Retry-After": String(retryAfterSeconds) },
    },
  );
}
