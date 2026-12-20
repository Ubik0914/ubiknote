import "server-only";

/**
 * Single-use enforcement for authorization codes.
 *
 * OAuth 2.1 requires a code be redeemable exactly once. A code here is a
 * sealed value rather than a database row (lib/oauth/tokens.ts), so "has this
 * one been used?" needs somewhere to remember it. This is that somewhere, and
 * it degrades exactly the way lib/security/rate-limit.ts does:
 *
 * - With `UPSTASH_REDIS_REST_URL` + `_TOKEN` set, `SET NX` in the shared store
 *   makes the check atomic and correct across every serverless instance.
 * - Without them, a per-instance Set catches the common case (a replay landing
 *   on the same warm instance) and misses the rest.
 *
 * What holds even when the memory of a code is missed entirely: the code
 * expires 60 seconds after it is issued, it is bound to one client_id and one
 * exact redirect_uri, and redeeming it requires the PKCE verifier for the
 * challenge it carries. So a replay is only useful to someone who already
 * holds the verifier — which is the legitimate client. Setting Upstash closes
 * the remaining gap, and the README says so.
 */

const seen = new Map<string, number>();
const MAX_TRACKED = 10_000;

function upstashConfig(): { url: string; token: string } | null {
  const url = process.env.UPSTASH_REDIS_REST_URL;
  const token = process.env.UPSTASH_REDIS_REST_TOKEN;
  if (!url || !token) return null;
  return { url: url.replace(/\/$/, ""), token };
}

function consumeInMemory(jti: string, ttlMs: number): boolean {
  const now = Date.now();
  if (seen.size > MAX_TRACKED) {
    for (const [key, expiry] of seen) if (expiry <= now) seen.delete(key);
  }
  const existing = seen.get(jti);
  if (existing !== undefined && existing > now) return false;
  seen.set(jti, now + ttlMs);
  return true;
}

async function consumeShared(
  cfg: { url: string; token: string },
  jti: string,
  ttlMs: number,
): Promise<boolean> {
  const res = await fetch(`${cfg.url}/pipeline`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${cfg.token}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify([["SET", `oauth:code:${jti}`, "1", "NX", "PX", String(ttlMs)]]),
    cache: "no-store",
  });
  if (!res.ok) throw new Error(`Upstash ${res.status}`);
  const parsed = (await res.json()) as Array<{ result?: string | null; error?: string }>;
  const first = parsed[0];
  if (!first || first.error) throw new Error(first?.error ?? "Upstash malformed response");
  // SET ... NX answers "OK" when it stored the key and null when it was
  // already there — i.e. null means this code has been redeemed before.
  return first.result === "OK";
}

/**
 * Marks `jti` as redeemed. Returns true the first time and false for a
 * replay. `ttlMs` should outlive the code itself so a replay arriving just
 * after expiry is still recognised rather than merely expired.
 */
export async function consumeOnce(jti: string, ttlMs: number): Promise<boolean> {
  const cfg = upstashConfig();
  if (cfg) {
    try {
      return await consumeShared(cfg, jti, ttlMs);
    } catch {
      // Shared store unreachable — fall back rather than refuse every
      // sign-in. Same tradeoff the rate limiter makes.
      return consumeInMemory(jti, ttlMs);
    }
  }
  return consumeInMemory(jti, ttlMs);
}

/** Test seam: drops the per-instance memory. */
export function resetReplayMemory(): void {
  seen.clear();
}
